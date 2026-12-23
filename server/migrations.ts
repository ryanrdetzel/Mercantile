import { DatabaseSync } from 'node:sqlite';

const schema1 = `
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL,
    roast TEXT NOT NULL, notes TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL,
    createdAt TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL,
    key TEXT NOT NULL UNIQUE, request TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS order_items (
    orderId INTEGER NOT NULL REFERENCES orders(id), productId INTEGER NOT NULL,
    quantity INTEGER NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS order_product ON order_items(orderId, productId);
`;

export function migrate(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = ON; SAVEPOINT migrate_schema');
  try {
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version > 2) throw new Error(`Unsupported database schema version ${version}`);
    if (version < 1) {
      db.exec(schema1);
      db.exec('PRAGMA user_version = 1');
    }
    if (version < 2) {
      db.exec(`
        CREATE TABLE customers (
          id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE
        );
        ALTER TABLE orders ADD COLUMN customerId INTEGER REFERENCES customers(id);
        CREATE TABLE payments (
          orderId INTEGER PRIMARY KEY REFERENCES orders(id),
          amount INTEGER NOT NULL CHECK (amount >= 0), createdAt TEXT NOT NULL
        );
        CREATE TABLE refunds (
          id INTEGER PRIMARY KEY, orderId INTEGER NOT NULL REFERENCES payments(orderId),
          amount INTEGER NOT NULL CHECK (amount > 0), createdAt TEXT NOT NULL
        );
        CREATE INDEX refunds_order ON refunds(orderId);
        CREATE TABLE inventory (
          id INTEGER PRIMARY KEY, productId INTEGER NOT NULL REFERENCES products(id),
          orderId INTEGER REFERENCES orders(id), delta INTEGER NOT NULL,
          reason TEXT NOT NULL CHECK (reason IN ('opening','sale','cancel','adjustment')),
          createdAt TEXT NOT NULL
        );
        CREATE INDEX inventory_product ON inventory(productId);
        INSERT INTO customers (name,email)
          SELECT name,email FROM (
            SELECT id,name,lower(trim(email)) AS email,
              row_number() OVER (PARTITION BY lower(trim(email)) ORDER BY id) AS position
            FROM orders
          ) WHERE position = 1 ORDER BY id;
        UPDATE orders SET customerId =
          (SELECT id FROM customers WHERE email = lower(trim(orders.email)));
        INSERT INTO payments (orderId,amount,createdAt)
          SELECT id,total,createdAt FROM orders WHERE status = 'Collected';
      `);
      // Earlier stock movements are unknown: start the ledger at the observed balance.
      db.prepare(
        `INSERT INTO inventory (productId,orderId,delta,reason,createdAt)
        SELECT id,NULL,stock,'opening',? FROM products`,
      ).run(new Date().toISOString());
      db.exec('PRAGMA user_version = 2');
    }
    db.exec('RELEASE migrate_schema');
  } catch (error) {
    db.exec('ROLLBACK TO migrate_schema; RELEASE migrate_schema');
    throw error;
  }
}
