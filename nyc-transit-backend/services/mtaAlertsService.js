import axios from 'axios';
import { getStationIndex } from './stationIndexService.js';

// MTA subway service alerts. The JSON form of the feed is used because only it
// exposes MTA's alert type (Mercury extension), which the standard protobuf
// bindings drop. The other fields match the protobuf form.
const ALERTS_URL =
  'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json';
const MERCURY_ALERT = 'transit_realtime.mercury_alert';
const UPCOMING_WINDOW_SECONDS = 24 * 60 * 60;

const displayRouteId = (routeId) => {
  if (['FS', 'GS', 'H'].includes(routeId)) return 'S';
  if (routeId === 'SI') return 'SIR';
  return String(routeId || '').replace(/X$/, '');
};

const englishText = (translated) => {
  const items = translated?.translation || [];
  const plain = items.find((item) => item.language === 'en') || items[0];
  return plain?.text?.trim() || '';
};

const normalizePeriods = (alert) =>
  (alert.active_period || []).map((period) => ({
    start: Number(period.start) || null,
    end: Number(period.end) || null,
  }));

// The period that is running now, or else the next one that starts within 24 h.
// No periods at all means "always active".
export function alertStatusAt(periods, now) {
  if (periods.length === 0) return { status: 'active', period: { start: null, end: null } };
  const active = periods.find(
    ({ start, end }) => (!start || start <= now) && (!end || end >= now)
  );
  if (active) return { status: 'active', period: active };
  const upcoming = periods
    .filter(({ start }) => start > now && start <= now + UPCOMING_WINDOW_SECONDS)
    .sort((a, b) => a.start - b.start)[0];
  return upcoming ? { status: 'upcoming', period: upcoming } : null;
}

const alertCategory = (type, headline) => {
  const text = type || headline;
  if (/suspend|no trains/i.test(text)) return 'suspended';
  if (/skip|clos/i.test(text)) return 'skipped';
  if (/delay/i.test(text)) return 'delay';
  return 'notice';
};

// direction_id in the MTA feeds: 0 = northbound (N), 1 = southbound (S).
const entityDirection = (informed) => {
  const suffix = /[NS]$/.exec(informed.stop_id || '')?.[0];
  if (suffix) return suffix;
  if (informed.direction_id === 0) return 'N';
  if (informed.direction_id === 1) return 'S';
  return null;
};

// {
//   alertsByLine: { "N": [{ headline, kind }] }  whole-line alerts active now
//   alertsByStop: { "127": [alert] }             stop alerts, with their periods
// }
// `kind` is "delay" when the headline mentions delays, otherwise "alert".
// Stop alerts keep all their periods; the caller picks active/upcoming ones with
// alertStatusAt(), so a cached feed stays correct as time passes.
export function parseServiceAlerts(feed, now, index = getStationIndex()) {
  const alertsByLine = {};
  const alertsByStop = {};
  let count = 0;

  for (const entity of feed.entity) {
    const alert = entity.alert;
    if (!alert) continue;
    const headline = englishText(alert.header_text);
    if (!headline) continue;

    const periods = normalizePeriods(alert);
    const informed = alert.informed_entity || [];

    const stops = new Map();
    for (const item of informed) {
      const stationId = item.stop_id && index.parentOf(item.stop_id);
      if (!stationId) continue;
      if (!stops.has(stationId)) stops.set(stationId, { lines: new Set(), directions: new Set() });
      const stop = stops.get(stationId);
      if (item.route_id) stop.lines.add(displayRouteId(item.route_id));
      stop.directions.add(entityDirection(item));
    }
    if (stops.size > 0) {
      const type = alert[MERCURY_ALERT]?.alert_type || null;
      const shared = {
        id: entity.id,
        type,
        category: alertCategory(type, headline),
        headline,
        description: englishText(alert.description_text),
        periods,
      };
      for (const [stationId, { lines, directions }] of stops) {
        (alertsByStop[stationId] ??= []).push({
          ...shared,
          lines: [...lines].sort(),
          // null = both directions (or not stated)
          direction: directions.size === 1 ? [...directions][0] : null,
        });
      }
    }

    // Only alerts for a whole line (no specific stop) are attached to routes.
    if (alertStatusAt(periods, now)?.status !== 'active') continue;
    const lines = new Set(
      informed
        .filter((item) => item.route_id && !item.stop_id)
        .map((item) => displayRouteId(item.route_id))
    );
    if (lines.size === 0) continue;

    count += 1;
    const kind = /delay/i.test(headline) ? 'delay' : 'alert';
    for (const line of lines) {
      if (!alertsByLine[line]) alertsByLine[line] = [];
      if (!alertsByLine[line].some((existing) => existing.headline === headline)) {
        alertsByLine[line].push({ headline, kind });
      }
    }
  }

  return { alertsByLine, alertsByStop, count };
}

export async function fetchServiceAlerts() {
  const res = await axios.get(ALERTS_URL, { timeout: 8000 });
  if (!Array.isArray(res.data?.entity)) throw new Error('Unexpected alerts feed format');
  return {
    ...parseServiceAlerts(res.data, Math.floor(Date.now() / 1000)),
    timestamp: new Date().toISOString(),
  };
}
