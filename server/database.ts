import type { DatabaseSync } from 'node:sqlite';
import { migrate } from './migrations.ts';
import { defaults, seedData, type SeedOptions } from './seed.ts';

export function validate(db: DatabaseSync) {
  const rules = {
    'foreign key': 'PRAGMA foreign_key_check',
    customer:
      'SELECT 1 FROM orders o LEFT JOIN customers c ON c.id=o.customerId WHERE c.id IS NULL OR c.email<>lower(trim(o.email)) LIMIT 1',
    'order item':
      'SELECT 1 FROM order_items i LEFT JOIN products p ON p.id=i.productId WHERE p.id IS NULL OR i.quantity<=0 OR i.price<0 LIMIT 1',
    'order total':
      'SELECT 1 FROM orders o WHERE total IS NOT (SELECT sum(quantity*price) FROM order_items WHERE orderId=o.id) LIMIT 1',
    payment:
      "SELECT 1 FROM orders o LEFT JOIN payments p ON p.orderId=o.id WHERE (o.status='Collected')<>(p.orderId IS NOT NULL) OR p.amount<>o.total LIMIT 1",
    refund:
      'SELECT 1 FROM refunds r JOIN payments p ON r.orderId=p.orderId GROUP BY r.orderId HAVING sum(r.amount)>p.amount LIMIT 1',
    inventory:
      'SELECT 1 FROM products p LEFT JOIN (SELECT productId,sum(delta) balance FROM inventory GROUP BY productId) i ON i.productId=p.id WHERE p.stock<0 OR p.stock IS NOT i.balance LIMIT 1',
  };
  for (const [rule, query] of Object.entries(rules))
    if (db.prepare(query).get()) throw Error('Inconsistent ' + rule);
  return db
    .prepare(
      'SELECT (SELECT count(*) FROM products) products,(SELECT count(*) FROM customers) customers,(SELECT count(*) FROM orders) orders,(SELECT count(*) FROM payments) payments,(SELECT count(*) FROM refunds) refunds',
    )
    .get()!;
}

export function populate(db: DatabaseSync, options: SeedOptions, mode: 'startup' | 'seed' | 'reset') {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (mode === 'reset')
      db.exec(
        "DELETE FROM inventory;DELETE FROM refunds;DELETE FROM payments;DELETE FROM order_items;DELETE FROM orders;DELETE FROM customers;DELETE FROM products;DELETE FROM sqlite_sequence WHERE name='orders'",
      );
    const existing = db
      .prepare(
        'SELECT 1 FROM products UNION ALL SELECT 1 FROM orders UNION ALL SELECT 1 FROM customers LIMIT 1',
      )
      .get();
    if (existing && mode === 'seed')
      throw Error('Shop already has data; use db:reset --confirm to replace it.');
    if (!existing) {
      seedData(db, options);
      validate(db);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export function initialize(db: DatabaseSync, profile: SeedOptions['profile'] = 'standard') {
  migrate(db);
  populate(db, { ...defaults, profile }, 'startup');
}
