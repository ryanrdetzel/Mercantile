import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initialize, populate, validate } from '../server/database.ts';
import { defaults } from '../server/seed.ts';

test('standard startup, seeded history, reset and corruption detection', () => {
  const db = new DatabaseSync(':memory:');
  try {
    initialize(db);
    const snapshot = () =>
      ['products', 'customers', 'orders', 'order_items', 'inventory', 'payments', 'refunds'].map(
        (table) => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all(),
      );
    const original = snapshot();
    assert.deepEqual(
      original.slice(0, 3).map((rows) => rows.length),
      [24, 50, 200],
    );
    assert.ok(
      db.prepare('SELECT 1 FROM refunds r JOIN payments p USING(orderId) WHERE r.amount=p.amount').get(),
    );
    assert.ok(
      db.prepare('SELECT 1 FROM refunds r JOIN payments p USING(orderId) WHERE r.amount<p.amount').get(),
    );
    initialize(db, 'minimal');
    assert.deepEqual(snapshot(), original);
    populate(db, { ...defaults, seed: 0, date: '2024-02-29' }, 'reset');
    assert.notDeepEqual(snapshot()[1], original[1]);
    assert.equal(db.prepare('SELECT max(createdAt) d FROM orders').get()?.d, '2024-02-29T18:00:00.000Z');
    populate(db, defaults, 'reset');
    assert.deepEqual(snapshot(), original);
    db.exec('UPDATE products SET stock=0 WHERE id=1');
    assert.throws(() => validate(db), /inventory/);
    db.exec('UPDATE orders SET total=0 WHERE id=1');
    assert.throws(() => validate(db), /order total/);
  } finally {
    db.close();
  }
});
test('CLI leaves populated databases untouched unless reset is confirmed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shop-'));
  const file = join(dir, 'db.sqlite');
  const run = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ['server/db.ts', ...args], {
        env: { ...process.env, MERCANTILE_DB: file },
        encoding: 'utf8',
        stdio: 'pipe',
      }),
    );
  try {
    run('init');
    assert.equal(run('check').orders, 0);
    run('seed', '--profile', 'minimal');
    assert.throws(() => run('seed'), /already has data/);
    assert.throws(() => run('reset'), /confirm/);
    for (const args of [
      ['--profile', 'unknown'],
      ['--seed', '-1'],
      ['--date', '2025-02-29'],
    ])
      assert.throws(() => run('reset', '--confirm', ...args));
    assert.equal(run('check').products, 8);
    run('reset', '--confirm', '--profile', 'established');
    assert.equal(run('check').orders, 15000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
