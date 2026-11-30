import 'dotenv/config';
import compression from 'compression';
import cors from 'cors';
import frontendLocator from './frontendFile.cjs';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCache } from './services/cacheService.js';
import { getEntrances } from './services/entranceService.js';
import { fetchAllSubwayLines, resolveStop } from './services/mtaMultiFeedService.js';
import {
  equipmentForStations,
  fetchAccessibilityOutages,
  getEquipmentIndex,
} from './services/mtaExtrasService.js';
import { fetchServiceAlerts } from './services/mtaAlertsService.js';
import { initStaticStops } from './services/staticMapService.js';
import {
  alertsForStations,
  arrivalsForStation,
  buildArrivalsIndex,
  describeEntrances,
  mergeTransfers,
} from './services/stationGuideService.js';
import { getStationIndex } from './services/stationIndexService.js';
import { getMapData } from './services/mapService.js';
import {
  getRoutePlannerStats,
  getStationRouteLines,
  getStations,
  initRoutePlanner,
  planRoutes,
  serviceDayFor,
  transfersFrom,
} from './services/routePlanningService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..');
const { findFrontendFile } = frontendLocator;
const PORT = Number(process.env.PORT) || 5000;

const app = express();
const cache = createCache();

const TRAINS_TTL_MS = 15_000;
const OUTAGES_TTL_MS = 60_000;
const TRAINS_MAX_STALE_MS = 5 * 60_000;
const OUTAGES_MAX_STALE_MS = 30 * 60_000;
const ALERTS_TTL_MS = 60_000;
const ALERTS_MAX_STALE_MS = 10 * 60_000;
const SERVICE_DAYS = ['weekday', 'saturday', 'sunday'];

app.disable('x-powered-by');
app.use(compression());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',').map((value) => value.trim())
      : true,
  })
);
app.use(express.json({ limit: '100kb' }));

const normalizeLiveTrips = (trips) => {
  const now = Math.floor(Date.now() / 1000);
  const normalized = [];

  for (const trip of trips) {
    const futureStops = (trip.stopTimeUpdates || [])
      .filter((stop) => {
        const time = stop.arrivalTime || stop.departureTime;
        return !time || time >= now - 120;
      })
      .sort((a, b) => {
        const aTime = a.arrivalTime || a.departureTime || Infinity;
        const bTime = b.arrivalTime || b.departureTime || Infinity;
        return aTime - bTime;
      });

    if (futureStops.length === 0) continue;
    normalized.push({
      ...trip,
      stopTimeUpdates: futureStops.slice(0, 8),
      nextStop: { ...futureStops[0], ...resolveStop(futureStops[0].stopId) },
    });
  }

  return normalized;
};

const loadTrains = async () => {
  const allTrips = await fetchAllSubwayLines();
  const trips = normalizeLiveTrips(allTrips);
  return {
    trainCount: trips.length,
    trains: trips,
    timestamp: new Date().toISOString(),
    // Used by the station guide only; not part of the live trains response.
    arrivals: buildArrivalsIndex(allTrips, getStationIndex().parentOf),
  };
};

const loadAlerts = () => fetchServiceAlerts();

const getTrains = () =>
  cache.get('trains:live', TRAINS_TTL_MS, loadTrains, { maxStaleMs: TRAINS_MAX_STALE_MS });
const getOutages = () =>
  cache.get('accessibility:outages', OUTAGES_TTL_MS, loadOutages, {
    maxStaleMs: OUTAGES_MAX_STALE_MS,
  });
const getAlerts = () =>
  cache.get('alerts:service', ALERTS_TTL_MS, loadAlerts, { maxStaleMs: ALERTS_MAX_STALE_MS });

const loadOutages = async () => {
  const { current, upcoming, upcomingCount } = await fetchAccessibilityOutages();
  return {
    outages: current,
    upcoming,
    upcomingCount,
    timestamp: new Date().toISOString(),
  };
};

app.get('/api/v1/health', async (_req, res, next) => {
  try {
    res.json({
      status: 'ok',
      service: 'nyc-transit-backend',
      timestamp: new Date().toISOString(),
      cache: cache.stats(),
      routePlanner: await getRoutePlannerStats(),
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/v1/stations', async (_req, res, next) => {
  try {
    const stations = await getStations();
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      count: stations.length,
      stations,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

// Station guide: alerts, elevators/escalators, transfers, entrances and next
// trains for one station and its complex. Every block fails on its own with
// { available: false }, so an unreachable feed is never shown as "no problems".
const guideBlock = async (load) => {
  try {
    return { available: true, ...(await load()) };
  } catch (error) {
    console.warn('[Station guide]', error.message);
    return { available: false };
  }
};
const freshness = ({ stale, ageSeconds }) => ({ stale, ageSeconds });

app.get('/api/v1/stations/:id/guide', async (req, res, next) => {
  try {
    const index = getStationIndex();
    const directory = new Map((await getStations()).map((station) => [station.id, station]));
    const id = index.parentOf(req.params.id);
    const station = directory.get(id);
    if (!station) {
      return res.status(404).json({
        error: 'unknown_station',
        message: `Unknown station: ${req.params.id}`,
      });
    }

    const now = Math.floor(Date.now() / 1000);
    const complex = index.stationsInComplex(id);
    const info = index.get(id);
    const describe = (stationId) => {
      const member = directory.get(stationId);
      // Daytime lines as MTA signs them; the route graph also includes reroutes.
      return { name: member?.name || stationId, lines: index.get(stationId)?.routes || [] };
    };

    const [alerts, equipment, transfers, arrivals] = await Promise.all([
      guideBlock(async () => {
        const result = await getAlerts();
        return {
          items: alertsForStations(result.value.alertsByStop, complex, id, now),
          ...freshness(result),
        };
      }),
      guideBlock(async () => {
        const [result, list] = await Promise.all([getOutages(), getEquipmentIndex()]);
        if (list.size === 0) throw new Error('Equipment list is unavailable');
        return {
          items: equipmentForStations(complex, list, {
            current: result.value.outages,
            upcoming: result.value.upcoming,
          }),
          ...freshness(result),
        };
      }),
      guideBlock(async () => ({
        items: mergeTransfers(
          (await transfersFrom(id)).map((transfer) => ({ ...transfer, ...describe(transfer.toStationId) })),
          complex,
          id,
          describe,
          index.complexIdOf
        ),
      })),
      guideBlock(async () => {
        const result = await getTrains();
        return {
          ...arrivalsForStation(
            result.value.arrivals,
            id,
            now,
            (stopId) => resolveStop(index.parentOf(stopId) || stopId).stopName
          ),
          ...freshness(result),
        };
      }),
    ]);

    const entrances = await guideBlock(async () => {
      const all = getEntrances();
      if (!all) throw new Error('Entrance data is unavailable');
      return {
        items: describeEntrances(all[info.complexId] || [], {
          station,
          stepFreeStation: complex.some((stationId) => index.get(stationId).ada >= 1),
          equipment: equipment.available ? equipment.items : null,
        }),
      };
    });

    res.set('Cache-Control', 'no-store');
    return res.json({
      station: {
        id,
        name: station.name,
        lines: info.routes,
        complexId: info.complexId,
        northLabel: info.northLabel,
        southLabel: info.southLabel,
      },
      complex: complex.map((stationId) => ({ id: stationId, ...describe(stationId) })),
      alerts,
      equipment,
      transfers,
      entrances,
      arrivals,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/v1/trains/live', async (_req, res, next) => {
  try {
    const result = await getTrains();
    const { arrivals: _arrivals, ...live } = result.value;

    res.set('Cache-Control', 'no-store');
    res.json({
      ...live,
      cached: result.cached,
      stale: result.stale,
      ageSeconds: result.ageSeconds,
      cachedAt: result.cachedAt,
    });
  } catch (error) {
    next(error);
  }
});

const sendMapData = async (_req, res, next) => {
  try {
    const data = await getMapData(getStationRouteLines);
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(data);
  } catch (error) {
    next(error);
  }
};

app.get('/api/v1/routes/shapes', sendMapData);
app.get('/api/v1/map', sendMapData);

app.get('/api/v1/accessibility', async (_req, res, next) => {
  try {
    const result = await getOutages();
    const { upcoming: _upcoming, ...current } = result.value;
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      ...current,
      outageCount: result.value.outages.length,
      cached: result.cached,
      stale: result.stale,
      ageSeconds: result.ageSeconds,
      cachedAt: result.cachedAt,
    });
  } catch (error) {
    next(error);
  }
});

// Optional inputs for route planning. Each fails soft: if a feed is down the
// route is still planned, without that information.
const getPlanningContext = async () => {
  const context = { blockedStationIds: new Set(), alertsByLine: null, outageDataAvailable: true };

  try {
    const outages = await getOutages();
    for (const outage of outages.value.outages) {
      // A non-redundant elevator outage removes step-free access to the station.
      if (outage.equipmentType === 'Elevator' && outage.stopId && !outage.redundant) {
        context.blockedStationIds.add(outage.stopId);
      }
    }
  } catch (error) {
    context.outageDataAvailable = false;
  }

  try {
    const alerts = await getAlerts();
    context.alertsByLine = alerts.value.alertsByLine;
  } catch (error) {
    context.alertsByLine = null;
  }
  return context;
};

const sendRoutePlan = async (req, res, next) => {
  try {
    const { origin, destination } = req.query;
    if (!origin || !destination) {
      return res.status(400).json({
        error: 'missing_parameters',
        message: 'Both origin and destination station IDs are required.',
      });
    }

    const maxOptions = Math.min(
      3,
      Math.max(1, Number(req.query.maxOptions) || 3)
    );
    const accessible = ['true', '1'].includes(String(req.query.accessible));
    const dayType = SERVICE_DAYS.includes(req.query.day) ? req.query.day : serviceDayFor();

    const context = await getPlanningContext();
    const result = await planRoutes(origin, destination, maxOptions, {
      accessible,
      dayType,
      blockedStationIds: context.blockedStationIds,
      alertsByLine: context.alertsByLine,
    });
    if (result.error === 'unknown_station') {
      return res.status(404).json(result);
    }
    return res.json({ ...result, outageDataAvailable: context.outageDataAvailable });
  } catch (error) {
    return next(error);
  }
};

app.get('/api/v1/routes/plan', sendRoutePlan);
app.get('/api/v1/routes', sendRoutePlan);

app.get('/full_graph.json', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(PROJECT_DIR, 'full_graph.json'));
});

app.get(['/distance-config.js', '/distance.js', '/carbon.js', '/eco-score.js', '/data/transit-network.json'], (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.sendFile(path.join(PROJECT_DIR, req.path));
});

app.get('/achievements.js', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.sendFile(path.join(PROJECT_DIR, 'achievements.js'));
});

app.get(['/', '/index.html'], (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(findFrontendFile());
  } catch (error) {
    next(error);
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({
    error: 'not_found',
    message: 'The requested API endpoint does not exist.',
  });
});

app.use((error, _req, res, _next) => {
  console.error('[API Error]', error);
  res.status(500).json({
    error: 'internal_server_error',
    message:
      process.env.NODE_ENV === 'production'
        ? 'The server could not complete the request.'
        : error.message,
  });
});

const start = async () => {
  await Promise.all([initStaticStops(), initRoutePlanner()]);
  const routeStats = await getRoutePlannerStats();

  // Refresh live data in the background while clients are polling, so requests
  // are served from cache. Pauses after 2 minutes without requests.
  cache.keepFresh('trains:live', loadTrains, { intervalMs: TRAINS_TTL_MS - 1_000 });
  cache.keepFresh('accessibility:outages', loadOutages, { intervalMs: OUTAGES_TTL_MS - 5_000 });
  cache.keepFresh('alerts:service', loadAlerts, { intervalMs: ALERTS_TTL_MS - 5_000 });

  const server = app.listen(PORT, () => {
    console.log(`NYC Transit Hub backend listening on http://localhost:${PORT}`);
    console.log(
      `Route planner: ${routeStats.stationNodes} stations, ${routeStats.platformNodes} platform nodes, ${routeStats.routeAwareEdges} route-aware train edges`
    );
    console.log(`Frontend: ${findFrontendFile()}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start().catch((error) => {
  console.error('Server startup failed:', error);
  process.exit(1);
});
