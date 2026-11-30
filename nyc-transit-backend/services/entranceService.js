// Street entrances per station complex (data/entrances.json, built by
// scripts/fetchEntrances.mjs). Returns null when the file is missing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.resolve(__dirname, '../data/entrances.json');

let cached;
export function getEntrances() {
  if (cached === undefined) {
    try {
      cached = JSON.parse(fs.readFileSync(FILE, 'utf8')).complexes;
    } catch (error) {
      console.warn('[Entrances] data/entrances.json is not available:', error.message);
      cached = null;
    }
  }
  return cached;
}
