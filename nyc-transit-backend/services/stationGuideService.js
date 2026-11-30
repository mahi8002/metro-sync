// Pure helpers that assemble the station guide. No network access here: callers
// pass in data that is already loaded, so this is easy to test.
import { alertStatusAt } from './mtaAlertsService.js';

const ARRIVALS_PER_DIRECTION = 3;

// Upcoming departures by parent station, built from the full trip data (before
// the live endpoint trims each trip to its next stops).
// { "127": { N: [{ route, time, lastStopId }], S: [...] } }
export function buildArrivalsIndex(trips, parentOf) {
  const byStation = {};
  for (const trip of trips) {
    const updates = trip.stopTimeUpdates || [];
    const lastStopId = updates.at(-1)?.stopId;
    for (const update of updates) {
      const direction = /[NS]$/.exec(update.stopId || '')?.[0];
      const time = update.departureTime || update.arrivalTime;
      const station = parentOf(update.stopId);
      // At its last stop a train only drops riders off.
      if (!direction || !time || !station || update.stopId === lastStopId) continue;
      byStation[station] ??= { N: [], S: [] };
      byStation[station][direction].push({ route: trip.routeId, time, lastStopId });
    }
  }
  return byStation;
}

export function arrivalsForStation(arrivalsIndex, stationId, now, stopName) {
  const pick = (direction) =>
    (arrivalsIndex[stationId]?.[direction] || [])
      .filter(({ time }) => time >= now)
      .sort((a, b) => a.time - b.time)
      .slice(0, ARRIVALS_PER_DIRECTION)
      .map(({ route, time, lastStopId }) => ({
        route,
        time,
        inSeconds: time - now,
        headsign: stopName(lastStopId),
      }));
  return { N: pick('N'), S: pick('S') };
}

// Alerts for the station and the rest of its complex, active now or starting
// within 24 hours. One alert covering several stations is listed once.
export function alertsForStations(alertsByStop, stationIds, ownId, now) {
  const byId = new Map();
  for (const stationId of stationIds) {
    for (const alert of alertsByStop[stationId] || []) {
      const state = alertStatusAt(alert.periods, now);
      if (!state) continue;
      const { periods: _periods, ...rest } = alert;
      const existing = byId.get(alert.id);
      if (!existing) {
        byId.set(alert.id, {
          ...rest,
          status: state.status,
          start: state.period.start,
          end: state.period.end,
          stationIds: [stationId],
        });
        continue;
      }
      existing.stationIds.push(stationId);
      existing.lines = [...new Set([...existing.lines, ...alert.lines])].sort();
      if (existing.direction !== alert.direction) existing.direction = null;
    }
  }
  const severity = { suspended: 0, skipped: 1, delay: 2, notice: 3 };
  const rank = (alert) =>
    (alert.status === 'active' ? 0 : 100) +
    (alert.stationIds.includes(ownId) ? 0 : 10) +
    severity[alert.category];
  return [...byId.values()].sort((a, b) => rank(a) - rank(b) || (a.start || 0) - (b.start || 0));
}

// Published transfers plus complex members that transfers.txt does not list
// (time unknown: never invented).
export function mergeTransfers(published, complexStationIds, ownId, describe, complexIdOf) {
  const listed = new Set(published.map((transfer) => transfer.toStationId));
  const own = complexIdOf(ownId);
  return [
    ...published.map((transfer) => ({
      ...transfer,
      sameComplex: Boolean(own) && complexIdOf(transfer.toStationId) === own,
    })),
    ...complexStationIds
      .filter((id) => id !== ownId && !listed.has(id))
      .map((id) => ({
        toStationId: id,
        ...describe(id),
        minTransferSeconds: null,
        sameComplex: true,
      })),
  ];
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const sideOf = (station, entrance) => {
  const north = entrance.lat - station.lat;
  const east = (entrance.lon - station.lon) * Math.cos((station.lat * Math.PI) / 180);
  return COMPASS[Math.round(Math.atan2(east, north) / (Math.PI / 4) + 8) % 8];
};

// stepFree: "yes" (ramp, or elevator with every street elevator in service),
// "check" (elevator entrance, but a street elevator is out or state unknown),
// "no". Entrances cannot be matched to one elevator, so "check" is cautious.
export function describeEntrances(entrances, { station, stepFreeStation, equipment }) {
  const streetElevators = (equipment || []).filter(
    (item) => item.type === 'Elevator' && item.streetLevel
  );
  const elevatorState =
    equipment && streetElevators.length > 0 && !streetElevators.some((item) => item.down)
      ? 'yes'
      : 'check';
  return entrances.map((entrance) => {
    let stepFree = 'no';
    if (stepFreeStation && /ramp/i.test(entrance.type)) stepFree = 'yes';
    if (stepFreeStation && entrance.type === 'Elevator') stepFree = elevatorState;
    return { ...entrance, side: sideOf(station, entrance), stepFree };
  });
}
