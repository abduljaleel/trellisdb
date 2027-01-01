#!/usr/bin/env node
/** Load a demo dataset into data/trellis.db. Safe to re-run (drops first). */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './lib/store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.TRELLIS_DB ?? path.join(here, 'data', 'trellis.db');
const store = new Store(dbFile);

const people = [
  { id: 'ada', name: 'Ada Lovelace', team: 'research', level: 6, active: true, joined: '2023-02-14' },
  { id: 'grace', name: 'Grace Hopper', team: 'platform', level: 7, active: true, joined: '2022-08-01' },
  { id: 'alan', name: 'Alan Turing', team: 'research', level: 7, active: false, joined: '2021-05-30' },
  { id: 'katherine', name: 'Katherine Johnson', team: 'data', level: 5, active: true, joined: '2024-01-09' },
  { id: 'linus', name: 'Linus Torvalds', team: 'platform', level: 6, active: true, joined: '2020-11-11' },
];

const events = [
  { id: 'e1', person: 'ada', kind: 'deploy', minutes: 12 },
  { id: 'e2', person: 'grace', kind: 'review', minutes: 35 },
  { id: 'e3', person: 'ada', kind: 'review', minutes: 18 },
  { id: 'e4', person: 'katherine', kind: 'deploy', minutes: 24 },
  { id: 'e5', person: 'linus', kind: 'incident', minutes: 52 },
];

for (const name of ['people', 'events']) {
  const exists = store.listCollections().some((c) => c.name === name);
  if (exists) store.dropCollection(name);
}

store.createCollection('people');
store.createCollection('events');
store.insertMany('people', people);
store.insertMany('events', events);

console.log(`Seeded ${dbFile}`);
console.log(store.stats());
store.close();
