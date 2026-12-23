import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaults, profiles, type SeedOptions } from './seed.ts';
import { populate, validate } from './database.ts';
import { migrate } from './migrations.ts';
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    profile: { type: 'string' },
    date: { type: 'string' },
    seed: { type: 'string' },
    confirm: { type: 'boolean' },
  },
});
const [command] = positionals;
if (positionals.length !== 1 || !['init', 'seed', 'reset', 'check'].includes(command))
  throw Error('Expected init, seed, reset or check');
if (command === 'reset' && !values.confirm)
  throw Error('Stop the shop, back up your database and pass --confirm to reset.');
if (command !== 'reset' && values.confirm) throw Error('--confirm is only for reset');
if ((command === 'init' || command === 'check') && Object.keys(values).length)
  throw Error('Use seed or reset for profile options');
const profile = values.profile ?? defaults.profile;
const date = values.date ?? defaults.date;
const seed = Number(values.seed ?? defaults.seed);
if (!Object.hasOwn(profiles, profile)) throw Error('Unknown profile: ' + profile);
if (
  !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
  !Number.isFinite(Date.parse(date)) ||
  new Date(date).toISOString().slice(0, 10) !== date
)
  throw Error('Expected UTC date YYYY-MM-DD');
if (!/^\d+$/.test(String(values.seed ?? seed)) || seed > 0xffffffff)
  throw Error('Expected unsigned 32-bit seed');
const file = process.env.MERCANTILE_DB ?? 'data/shop.sqlite';
if (!file || file === ':memory:') throw Error('Use a persistent MERCANTILE_DB file');
if (command !== 'check') mkdirSync(dirname(file), { recursive: true });
const db = new DatabaseSync(file, { readOnly: command === 'check' });
try {
  if (command !== 'check') migrate(db);
  if (command === 'seed' || command === 'reset')
    populate(db, { profile: profile as SeedOptions['profile'], seed, date }, command);
  console.log(
    JSON.stringify({
      file,
      command,
      ...(command === 'check' ? validate(db) : command === 'init' ? {} : { profile, seed, date }),
    }),
  );
} finally {
  db.close();
}
