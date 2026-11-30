// Station guide joins, with local fake data only (no MTA requests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStationIndex, getStationIndex } from '../services/stationIndexService.js';
import { alertStatusAt, parseServiceAlerts } from '../services/mtaAlertsService.js';
import { equipmentForStations, equipmentStationIds } from '../services/mtaExtrasService.js';
import { transfersFrom } from '../services/routePlanningService.js';
import {
  alertsForStations,
  arrivalsForStation,
  buildArrivalsIndex,
  describeEntrances,
  mergeTransfers,
} from '../services/stationGuideService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOW = 1_800_000_000;
const HOUR = 3600;

const index = createStationIndex({
  127: { complexId: '611' },
  725: { complexId: '611' },
  R16: { complexId: '611' },
  L06: { complexId: '119' },
  S31: { complexId: null },
});

const entity = (id, { informed, periods = [], type, headline = `headline ${id}` }) => ({
  id,
  alert: {
    active_period: periods,
    informed_entity: informed,
    header_text: { translation: [{ text: `<p>${id}</p>`, language: 'en-html' }, { text: headline, language: 'en' }] },
    description_text: { translation: [{ text: 'details', language: 'en' }] },
    ...(type ? { 'transit_realtime.mercury_alert': { alert_type: type } } : {}),
  },
});

test('platform ids resolve to the parent station and expand to the complex', () => {
  assert.equal(index.parentOf('127N'), '127');
  assert.equal(index.parentOf('127'), '127');
  assert.equal(index.parentOf('nope'), null);
  assert.deepEqual(index.stationsInComplex('127S').sort(), ['127', '725', 'R16']);
  assert.deepEqual(index.stationsInComplex('S31'), ['S31']);
  assert.deepEqual(index.stationsInComplex('nope'), []);
});

test('alert periods: active, upcoming within 24 hours, otherwise hidden', () => {
  assert.equal(alertStatusAt([], NOW).status, 'active');
  assert.equal(alertStatusAt([{ start: NOW - 1, end: null }], NOW).status, 'active');
  assert.equal(alertStatusAt([{ start: NOW - 9, end: NOW - 1 }], NOW), null);
  assert.equal(alertStatusAt([{ start: NOW + 25 * HOUR, end: null }], NOW), null);
  const recurring = [
    { start: NOW + 20 * HOUR, end: NOW + 21 * HOUR },
    { start: NOW + 2 * HOUR, end: NOW + 3 * HOUR },
  ];
  assert.deepEqual(alertStatusAt(recurring, NOW), { status: 'upcoming', period: recurring[1] });
});

test('alerts are grouped by stop without changing the whole-line alerts', () => {
  const { alertsByLine, alertsByStop, count } = parseServiceAlerts(
    {
      entity: [
        entity('line', { informed: [{ route_id: 'N' }], headline: 'N delays' }),
        entity('future-line', { informed: [{ route_id: 'Q' }], periods: [{ start: NOW + HOUR }] }),
        entity('skip', {
          informed: [{ route_id: 'L', stop_id: 'L06', direction_id: 0 }],
          type: 'Planned - Stops Skipped',
        }),
        entity('platform', { informed: [{ route_id: '1', stop_id: '127S' }] }),
        entity('both', {
          informed: [
            { route_id: '7', stop_id: '725', direction_id: 0 },
            { route_id: '7', stop_id: '725', direction_id: 1 },
          ],
          headline: '[7] no trains',
        }),
        entity('unknown-stop', { informed: [{ route_id: '7', stop_id: 'ZZZ' }] }),
      ],
    },
    NOW,
    index
  );
  assert.deepEqual(alertsByLine, { N: [{ headline: 'N delays', kind: 'delay' }] });
  assert.equal(count, 1);
  assert.deepEqual(Object.keys(alertsByStop).sort(), ['127', '725', 'L06']);
  const skip = alertsByStop.L06[0];
  assert.equal(skip.type, 'Planned - Stops Skipped');
  assert.equal(skip.category, 'skipped');
  assert.equal(skip.direction, 'N');
  assert.equal(skip.headline, 'headline skip');
  assert.equal(skip.description, 'details');
  assert.equal(alertsByStop['127'][0].direction, 'S');
  assert.equal(alertsByStop['725'][0].direction, null);
  assert.equal(alertsByStop['725'][0].category, 'suspended');
});

test('one alert covering several stations of a complex is listed once', () => {
  const base = { id: 'a', category: 'notice', headline: 'h', periods: [] };
  const byStop = {
    127: [{ ...base, lines: ['1'], direction: 'N' }],
    725: [{ ...base, lines: ['7'], direction: 'S' }],
    R16: [
      { ...base, id: 'b', category: 'suspended', lines: ['N'], direction: null, periods: [{ start: NOW + HOUR, end: null }] },
      { ...base, id: 'old', lines: ['N'], direction: null, periods: [{ start: 1, end: 2 }] },
    ],
  };
  const items = alertsForStations(byStop, ['127', '725', 'R16'], '127', NOW);
  assert.deepEqual(items.map((alert) => [alert.id, alert.status]), [['a', 'active'], ['b', 'upcoming']]);
  assert.deepEqual(items[0].lines, ['1', '7']);
  assert.equal(items[0].direction, null);
  assert.ok(!('periods' in items[0]));
});

test('equipment is left-joined with outages; complex ids are split', () => {
  assert.deepEqual(equipmentStationIds({ elevatorsgtfsstopid: '127/725//R16///' }), ['127', '725', 'R16']);
  assert.deepEqual(equipmentStationIds({}), []);
  const list = new Map(
    [
      { equipmentno: 'EL1', equipmenttype: 'EL', elevatorsgtfsstopid: '127/725', serving: 'Street to mezzanine', isactive: 'Y', redundant: 0 },
      { equipmentno: 'EL2', equipmenttype: 'EL', elevatorsgtfsstopid: '127', serving: 'Mezzanine to platform', isactive: 'Y', redundant: 1 },
      { equipmentno: 'ES3', equipmenttype: 'ES', elevatorsgtfsstopid: 'L06', serving: 'x', isactive: 'N', redundant: 0 },
    ].map((item) => [item.equipmentno, item])
  );
  const items = equipmentForStations(['127'], list, {
    current: [{ equipmentId: 'EL2', reason: 'Repair', estimatedReturn: 'soon' }],
    upcoming: [{ equipmentId: 'EL1', outageDate: 'd', estimatedReturn: 'e', reason: 'r' }],
  });
  assert.deepEqual(items.map((item) => [item.id, item.down]), [['EL2', true], ['EL1', false]]);
  assert.equal(items[0].reason, 'Repair');
  assert.equal(items[1].streetLevel, true);
  assert.equal(items[1].plannedOutages.length, 1);
  // isactive is not a fault flag.
  const inactive = equipmentForStations(['L06'], list, { current: [], upcoming: [] });
  assert.equal(inactive[0].down, false);
});

test('complex members missing from transfers.txt have no invented time', () => {
  const items = mergeTransfers(
    [{ toStationId: '725', name: 'Seven', lines: ['7'], minTransferSeconds: 180 }, { toStationId: 'L06', name: 'L', lines: ['L'], minTransferSeconds: 300 }],
    index.stationsInComplex('127'),
    '127',
    (id) => ({ name: id, lines: [] }),
    index.complexIdOf
  );
  assert.deepEqual(
    items.map((item) => [item.toStationId, item.minTransferSeconds, item.sameComplex]),
    [['725', 180, true], ['L06', 300, false], ['R16', null, true]]
  );
});

test('transfersFrom reads transfers.txt and leaves out the station itself', async () => {
  const items = await transfersFrom('127');
  const byId = Object.fromEntries(items.map((item) => [item.toStationId, item.minTransferSeconds]));
  assert.equal(byId['725'], 180);
  assert.equal(byId.A27, 300);
  assert.ok(!('127' in byId));
  assert.deepEqual(await transfersFrom('nope'), []);
});

test('entrances: side of the station and cautious step-free state', () => {
  const station = { lat: 40.75, lon: -73.98 };
  const entrances = [
    { lat: 40.751, lon: -73.98, type: 'Elevator' },
    { lat: 40.75, lon: -73.979, type: 'Stair/Ramp' },
    { lat: 40.749, lon: -73.981, type: 'Stair' },
  ];
  const elevator = (down) => [{ type: 'Elevator', streetLevel: true, down }];
  const states = (equipment, stepFreeStation = true) =>
    describeEntrances(entrances, { station, stepFreeStation, equipment }).map((e) => e.stepFree);
  assert.deepEqual(states(elevator(false)), ['yes', 'yes', 'no']);
  assert.deepEqual(states(elevator(true)), ['check', 'yes', 'no']);
  assert.deepEqual(states(null), ['check', 'yes', 'no']);
  assert.deepEqual(states(elevator(false), false), ['no', 'no', 'no']);
  assert.deepEqual(
    describeEntrances(entrances, { station, stepFreeStation: true, equipment: null }).map((e) => e.side),
    ['N', 'E', 'SW']
  );
});

test('arrivals: next three per direction, terminal named, last stop excluded', () => {
  const trip = (routeId, start) => ({
    routeId,
    stopTimeUpdates: [
      { stopId: '725N', arrivalTime: start, departureTime: start + 10 },
      { stopId: '127N', arrivalTime: start + 60, departureTime: null },
      { stopId: 'L06N', arrivalTime: start + 120, departureTime: null },
    ],
  });
  const trips = [trip('1', NOW + 400), trip('2', NOW), trip('3', NOW + 100), trip('1', NOW + 50), trip('1', NOW - 500)];
  const arrivals = buildArrivalsIndex(trips, index.parentOf);
  const result = arrivalsForStation(arrivals, '127', NOW, (id) => `name ${id}`);
  assert.deepEqual(result.N.map((item) => [item.route, item.inSeconds]), [['2', 60], ['1', 110], ['3', 160]]);
  assert.equal(result.N[0].headsign, 'name L06N');
  assert.deepEqual(result.S, []);
  assert.equal(arrivals.L06, undefined);
});

test('committed station and entrance data join on complex id', () => {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', name), 'utf8'));
  const { stations } = read('ada_stations.json');
  const { complexes } = read('entrances.json');
  const ids = new Set(Object.values(stations).map((station) => station.complexId));
  assert.ok(!ids.has(null) && !ids.has(undefined));
  for (const id of ids) assert.ok(complexes[id]?.length, `complex ${id} has entrances`);
  assert.equal(getStationIndex().stationsInComplex('127').length, 5);
});

test('frontend: every guide text exists in all six languages', () => {
  const root = path.join(__dirname, '..', '..');
  const file = fs.readdirSync(root).filter((name) => /^Metro Sync_v.*\.html$/.test(name)).sort().at(-1);
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const block = html.slice(html.indexOf('const GUIDE_TRANSLATIONS = {'));
  const source = block.slice(block.indexOf('{'), block.search(/\n    };/) + 6);
  const tables = new Function(`return ${source}`)();
  assert.deepEqual(Object.keys(tables), ['en', 'es', 'zh-CN', 'zh-TW', 'ru', 'ht']);
  for (const table of Object.values(tables)) {
    assert.deepEqual(Object.keys(table), Object.keys(tables.en));
  }
});
