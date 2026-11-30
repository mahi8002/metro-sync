// Station and station-complex index, built from data/ada_stations.json.
// The shared join key everywhere is the GTFS parent station id (e.g. "127").
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.resolve(__dirname, '../data/ada_stations.json');

export function createStationIndex(stations) {
  const complexMembers = new Map();
  for (const [id, station] of Object.entries(stations)) {
    if (!station.complexId) continue;
    if (!complexMembers.has(station.complexId)) complexMembers.set(station.complexId, []);
    complexMembers.get(station.complexId).push(id);
  }

  // Platform ids carry an N/S suffix ("127N"); alerts may use either form.
  const parentOf = (stopId) => {
    const id = String(stopId || '');
    if (stations[id]) return id;
    const base = id.replace(/[NS]$/, '');
    return stations[base] ? base : null;
  };
  const complexIdOf = (stopId) => stations[parentOf(stopId)]?.complexId || null;
  // Always includes the station itself, also when it has no complex id.
  const stationsInComplex = (stopId) => {
    const parent = parentOf(stopId);
    return parent ? complexMembers.get(complexIdOf(parent)) || [parent] : [];
  };
  const get = (stopId) => stations[parentOf(stopId)] || null;

  return { parentOf, complexIdOf, stationsInComplex, get };
}

let cached = null;
export function getStationIndex() {
  if (!cached) {
    let stations = {};
    try {
      stations = JSON.parse(fs.readFileSync(FILE, 'utf8')).stations;
    } catch (error) {
      // Live trains, alerts and routing must keep working without this file.
      console.warn('[Station index] data/ada_stations.json is not available:', error.message);
    }
    cached = createStationIndex(stations);
  }
  return cached;
}
