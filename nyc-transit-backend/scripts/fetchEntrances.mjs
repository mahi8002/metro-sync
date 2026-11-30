// Downloads MTA subway street entrances from the public NY open-data portal
// (dataset i9wp-a4ja) into data/entrances.json, grouped by station complex id.
// The dataset has no street names or corners: only coordinates, type and
// entry/exit flags. Run `npm run build:ada` first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const URL = 'https://data.ny.gov/resource/i9wp-a4ja.json?$limit=5000';

const res = await axios.get(URL, { timeout: 30000 });
if (!Array.isArray(res.data) || res.data.length === 0) {
  throw new Error('Unexpected response from data.ny.gov');
}
const stations = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'ada_stations.json'), 'utf8')
).stations;
const complexIds = new Set(Object.values(stations).map((station) => station.complexId));

const complexes = {};
let count = 0;
let unmatched = 0;
for (const row of res.data) {
  const lat = Number(row.entrance_latitude);
  const lon = Number(row.entrance_longitude);
  if (!complexIds.has(row.complex_id) || !lat || !lon) {
    unmatched += 1;
    continue;
  }
  (complexes[row.complex_id] ??= []).push({
    lat,
    lon,
    type: row.entrance_type,
    entryAllowed: row.entry_allowed === 'YES',
    exitAllowed: row.exit_allowed === 'YES',
    // Several ids are separated by "; " at some shared stations.
    stationIds: String(row.gtfs_stop_id || '').split(/[;,/\s]+/).filter(Boolean),
  });
  count += 1;
}

fs.writeFileSync(
  path.join(DATA_DIR, 'entrances.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), source: URL, complexes })
);
const missing = [...complexIds].filter((id) => !complexes[id]).length;
console.log(
  `Wrote data/entrances.json: ${count} entrances in ${Object.keys(complexes).length} complexes (${unmatched} unmatched, ${missing} complexes without entrances)`
);
