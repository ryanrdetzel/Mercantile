import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, ShopError } from '../server/store.ts';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../server/migrations.ts';

function setup(run: (store: Store, path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'mercantile-store-'));
  const path = join(dir, 'shop.sqlite');
  const store = new Store(path, 'minimal');
  try {
    run(store, path);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
function checkout(
  key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  items = [{ productId: 1, quantity: 2 }],
) {
  return { name: 'Ada Lovelace', email: 'ada@example.com', items, key };
}
function expectShopError(action: () => unknown, status: number): void {
  assert.throws(action, (error) => error instanceof ShopError && error.status === status);
}

test('seeds eight products once and persists stock and orders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mercantile-store-'));
  const path = join(dir, 'shop.sqlite');
  let store = new Store(path, 'minimal');
  assert.equal(store.products().length, 8);
  assert.equal(store.products()[0]?.name, 'Daybreak Blend');
  assert.equal(store.products()[0]?.roast, 'Medium');
  assert.equal(store.products()[6]?.roast, 'Decaf');
  store.setStock(1, 29);
  store.close();
  store = new Store(path, 'minimal');
  assert.equal(store.products()[0]?.stock, 29);
  assert.equal(store.orders().length, 0);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test('checkout snapshots prices, deducts stock, and identical key retries are idempotent', () =>
  setup((store) => {
    const request = checkout();
    const first = store.checkout(request);
    assert.equal(first.total, 3200);
    assert.deepEqual(first.items, [{ productId: 1, quantity: 2, name: 'Daybreak Blend', price: 1600 }]);
    assert.equal(store.products()[0]?.stock, 22);
    store.setStock(1, 50);
    const retry = store.checkout(request);
    assert.deepEqual(retry, first);
    assert.equal(store.products()[0]?.stock, 50);
    assert.equal(store.orders().length, 1);
  }));

test('checkout idempotency keys match valid UUIDs case-insensitively without side effects', () =>
  setup((store, path) => {
    const db = new DatabaseSync(path);
    try {
      const first = store.checkout(checkout());
      const snapshot = () => ({
        orders: store.orders(),
        products: store.products(),
        customers: db.prepare('SELECT id,name,email FROM customers ORDER BY id').all().map((row) => ({ ...row })),
        inventory: db
          .prepare('SELECT id,productId,orderId,delta,reason,createdAt FROM inventory ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
      });
      const before = snapshot();
      for (const key of [
        'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
        'aAaAaAaA-AaAa-4aAa-8aAa-AaAaAaAaAaAa',
      ]) {
        assert.deepEqual(store.checkout({ ...checkout(), key }), first);
        assert.deepEqual(snapshot(), before);
      }
      assert.deepEqual(
        store.checkout({
          name: '  Ada Lovelace  ',
          email: 'ADA@EXAMPLE.COM',
          items: [{ productId: 1, quantity: 2 }],
          key: 'AAAAaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        }),
        first,
      );
      assert.deepEqual(snapshot(), before);
      for (const changed of [
        checkout('aaaaaaaa-AAAA-4aaa-8aaa-aaaaaaaaaaaa', [{ productId: 1, quantity: 3 }]),
        { ...checkout(), key: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', name: 'Grace Hopper' },
        { ...checkout(), key: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', email: 'grace@example.com' },
        checkout('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', [{ productId: 2, quantity: 2 }]),
      ])
        expectShopError(() => store.checkout(changed), 409);
      assert.deepEqual(snapshot(), before);
    } finally {
      db.close();
    }
  }));

test('checkout accepts uppercase and mixed-case UUIDs and rejects malformed keys', () =>
  setup((store, path) => {
    const key = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    const order = store.checkout(checkout(key));
    assert.equal(order.id, 1);
    assert.equal(store.products()[0]?.stock, 22);
    for (const variant of [key.toLowerCase(), 'AaAaAaAa-AaAa-4aAa-8aAa-AaAaAaAaAaAa', key])
      assert.deepEqual(store.checkout(checkout(variant)), order);
    const db = new DatabaseSync(path);
    try {
      assert.equal(db.prepare('SELECT key FROM orders WHERE id = ?').get(order.id)?.key, key);
      assert.equal(db.prepare('SELECT count(*) AS count FROM orders').get()?.count, 1);
    } finally {
      db.close();
    }
    for (const invalid of [
      '',
      'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAA',
      'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA ',
      'GGGGGGGG-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
      'AAAAAAAA-AAAA-9AAA-8AAA-AAAAAAAAAAAA',
      'AAAAAAAA-AAAA-4AAA-CAAA-AAAAAAAAAAAA',
    ])
      expectShopError(() => store.checkout(checkout(invalid, [{ productId: 1, quantity: 1 }])), 400);
    assert.equal(store.orders().length, 1);
    assert.equal(store.products()[0]?.stock, 22);
  }));

test('legacy mixed-case idempotency keys resolve without rewriting stored data', () =>
  setup((store, path) => {
    const db = new DatabaseSync(path);
    try {
      const key = 'AaAaAaAa-AaAa-4aAa-8aAa-AaAaAaAaAaAa';
      const canonical = JSON.stringify({
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        items: [[1, 2]],
      });
      db.prepare(
        'INSERT INTO orders (name,email,createdAt,status,total,key,request,customerId) VALUES (?,?,?,?,?,?,?,NULL)',
      ).run(
        'Ada Lovelace',
        'ada@example.com',
        '2026-01-01T00:00:00.000Z',
        'Received',
        3200,
        key,
        canonical,
      );
      const { id } = db.prepare('SELECT last_insert_rowid() AS id').get() as { id: number };
      db.prepare(
        'INSERT INTO order_items (orderId,productId,quantity,name,price) VALUES (?,?,?,?,?)',
      ).run(id, 1, 2, 'Legacy Blend', 1600);
      const before = {
        orders: db
          .prepare('SELECT id,name,email,createdAt,status,total,key,request,customerId FROM orders ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
        items: db
          .prepare('SELECT orderId,productId,quantity,name,price FROM order_items ORDER BY rowid')
          .all()
          .map((row) => ({ ...row })),
        products: store.products(),
        inventory: db
          .prepare('SELECT id,productId,orderId,delta,reason,createdAt FROM inventory ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
      };
      const expected = store.checkout({ ...checkout(), key });
      assert.equal(expected.id, id);
      assert.equal(expected.total, 3200);
      assert.deepEqual(expected.items, [
        { productId: 1, quantity: 2, name: 'Legacy Blend', price: 1600 },
      ]);
      for (const variant of [key.toLowerCase(), key.toUpperCase(), key])
        assert.deepEqual(store.checkout({ ...checkout(), key: variant }), expected);
      assert.deepEqual(
        db
          .prepare('SELECT id,name,email,createdAt,status,total,key,request,customerId FROM orders ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
        before.orders,
      );
      assert.deepEqual(
        db
          .prepare('SELECT orderId,productId,quantity,name,price FROM order_items ORDER BY rowid')
          .all()
          .map((row) => ({ ...row })),
        before.items,
      );
      assert.deepEqual(store.products(), before.products);
      assert.deepEqual(
        db
          .prepare('SELECT id,productId,orderId,delta,reason,createdAt FROM inventory ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
        before.inventory,
      );
    } finally {
      db.close();
    }
  }));

test('legacy case-colliding idempotency keys are rejected as ambiguous even when details match', () =>
  setup((store, path) => {
    const db = new DatabaseSync(path);
    try {
      const upper = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
      const lower = upper.toLowerCase();
      const requests = [
        { name: 'Ada Lovelace', email: 'ada@example.com', items: [[1, 2]] },
        { name: 'Grace Hopper', email: 'grace@example.com', items: [[1, 3]] },
      ];
      const insert = db.prepare(
        'INSERT INTO orders (name,email,createdAt,status,total,key,request,customerId) VALUES (?,?,?,?,?,?,?,NULL)',
      );
      const insertItem = db.prepare(
        'INSERT INTO order_items (orderId,productId,quantity,name,price) VALUES (?,?,?,?,?)',
      );
      const keys = [upper, lower];
      for (let index = 0; index < keys.length; index++) {
        const request = requests[index]!;
        insert.run(
          request.name,
          request.email,
          `2026-01-0${index + 1}T00:00:00.000Z`,
          'Received',
          1600 * request.items[0]![1]!,
          keys[index]!,
          JSON.stringify(request),
        );
        const { id } = db.prepare('SELECT last_insert_rowid() AS id').get() as { id: number };
        insertItem.run(id, 1, request.items[0]![1]!, 'Daybreak Blend', 1600);
      }
      const snapshot = () => ({
        orders: db
          .prepare('SELECT id,name,email,createdAt,status,total,key,request,customerId FROM orders ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
        items: db
          .prepare('SELECT orderId,productId,quantity,name,price FROM order_items ORDER BY rowid')
          .all()
          .map((row) => ({ ...row })),
        products: store.products(),
        customers: db
          .prepare('SELECT id,name,email FROM customers ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
        inventory: db
          .prepare('SELECT id,productId,orderId,delta,reason,createdAt FROM inventory ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
      });
      const before = snapshot();
      const variants = [upper, lower, 'AaAaAaAa-AaAa-4aAa-8aAa-AaAaAaAaAaAa'];
      for (const key of variants) {
        expectShopError(() => store.checkout(checkout(key)), 409);
        expectShopError(
          () =>
            store.checkout({
              name: 'Grace Hopper',
              email: 'grace@example.com',
              items: [{ productId: 1, quantity: 3 }],
              key,
            }),
          409,
        );
      }
      assert.deepEqual(snapshot(), before);
    } finally {
      db.close();
    }
  }));

test('rejects a reused key with different details and invalid checkout payloads', () =>
  setup((store) => {
    store.checkout(checkout());
    expectShopError(
      () =>
        store.checkout(
          checkout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', [{ productId: 1, quantity: 3 }]),
        ),
      409,
    );
    for (const value of [
      null,
      {},
      checkout('bad'),
      checkout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', []),
      checkout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', [{ productId: 99, quantity: 1 }]),
      checkout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', [{ productId: 1, quantity: 0 }]),
      { ...checkout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), email: 'not-email' },
    ]) {
      expectShopError(() => store.checkout(value), 400);
    }
  }));

test('stock shortage does not partially deduct inventory', () =>
  setup((store) => {
    store.setStock(1, 1);
    expectShopError(
      () =>
        store.checkout(
          checkout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', [
            { productId: 1, quantity: 1 },
            { productId: 2, quantity: 99 },
          ]),
        ),
      409,
    );
    assert.equal(store.products()[0]?.stock, 1);
    assert.equal(store.orders().length, 0);
  }));

test('enforces order transitions and restores cancelled inventory only once', () =>
  setup((store) => {
    const order = store.checkout(checkout());
    expectShopError(() => store.updateOrder(order.id, 'Collected'), 409);
    assert.equal(store.updateOrder(order.id, 'Ready').status, 'Ready');
    expectShopError(() => store.updateOrder(order.id, 'Ready'), 409);
    assert.equal(store.updateOrder(order.id, 'Cancelled').status, 'Cancelled');
    assert.equal(store.products()[0]?.stock, 24);
    expectShopError(() => store.updateOrder(order.id, 'Cancelled'), 409);
    assert.equal(store.products()[0]?.stock, 24);
    expectShopError(() => store.updateOrder(999, 'Ready'), 404);
    expectShopError(() => store.updateOrder(order.id, 'nonsense'), 400);
  }));

test('collected orders cannot be cancelled and stock setter validates absolute values', () =>
  setup((store) => {
    const order = store.checkout(checkout());
    store.updateOrder(order.id, 'Ready');
    store.updateOrder(order.id, 'Collected');
    expectShopError(() => store.updateOrder(order.id, 'Cancelled'), 409);
    for (const value of [-1, 10000, 1.5, NaN, '5']) expectShopError(() => store.setStock(1, value), 400);
    expectShopError(() => store.setStock(0, 10), 400);
    expectShopError(() => store.setStock(99, 10), 404);
    assert.equal(store.setStock(1, 0).stock, 0);
    assert.equal(store.setStock(1, 9999).stock, 9999);
  }));

test('orders are newest first', () =>
  setup((store) => {
    const first = store.checkout(checkout());
    const second = store.checkout(
      checkout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', [{ productId: 2, quantity: 1 }]),
    );
    assert.deepEqual(
      store.orders().map((order) => order.id),
      [second.id, first.id],
    );
  }));

const legacySchema = `
  CREATE TABLE products (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL,
    roast TEXT NOT NULL, notes TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL
  );
  CREATE TABLE orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL,
    createdAt TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL,
    key TEXT NOT NULL UNIQUE, request TEXT NOT NULL
  );
  CREATE TABLE order_items (
    orderId INTEGER NOT NULL REFERENCES orders(id), productId INTEGER NOT NULL,
    quantity INTEGER NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX order_product ON order_items(orderId,productId);
`;

test('migrations initialize an empty database once and reject future schemas unchanged', () => {
  const db = new DatabaseSync(':memory:');
  try {
    migrate(db);
    migrate(db);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 2);
    for (const table of [
      'products',
      'orders',
      'order_items',
      'customers',
      'payments',
      'refunds',
      'inventory',
    ])
      assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count, 0);
    assert.throws(() =>
      db.prepare("INSERT INTO refunds (orderId,amount,createdAt) VALUES (1,1,'now')").run(),
    );
    db.exec('PRAGMA user_version = 3');
    assert.throws(() => migrate(db), /Unsupported database schema version 3/);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 3);
  } finally {
    db.close();
  }
});

for (const version of [0, 1]) {
  test(`migration preserves populated schema ${version} and backfills only known balances`, () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(legacySchema);
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec(`
        INSERT INTO products VALUES (1,'Coffee','Origin','Medium','Notes',1600,7),
          (2,'Decaf','Origin','Decaf','Notes',1800,0);
        INSERT INTO orders VALUES
          (1,'Ada','ADA@example.com','2026-01-01T00:00:00.000Z','Collected',3200,'one','original-one'),
          (2,'Ada New','ada@example.com','2026-01-02T00:00:00.000Z','Cancelled',1600,'two','original-two'),
          (3,'Grace','grace@example.com','2026-01-03T00:00:00.000Z','Ready',1800,'three','original-three');
        INSERT INTO order_items VALUES (1,1,2,'Old coffee name',1600),(2,1,1,'Coffee',1600),(3,2,1,'Decaf',1800);
      `);
      const orders = db.prepare('SELECT * FROM orders ORDER BY id').all();
      const items = db.prepare('SELECT * FROM order_items ORDER BY rowid').all();
      migrate(db);
      migrate(db);
      assert.deepEqual(
        db
          .prepare('SELECT id,name,email,createdAt,status,total,key,request FROM orders ORDER BY id')
          .all(),
        orders,
      );
      assert.deepEqual(db.prepare('SELECT * FROM order_items ORDER BY rowid').all(), items);
      assert.deepEqual(
        db
          .prepare('SELECT stock FROM products ORDER BY id')
          .all()
          .map((row) => row.stock),
        [7, 0],
      );
      assert.deepEqual(
        db
          .prepare('SELECT name,email FROM customers ORDER BY id')
          .all()
          .map((row) => ({ ...row })),
        [
          { name: 'Ada', email: 'ada@example.com' },
          { name: 'Grace', email: 'grace@example.com' },
        ],
      );
      const links = db.prepare('SELECT customerId FROM orders ORDER BY id').all();
      assert.equal(links[0]?.customerId, links[1]?.customerId);
      assert.notEqual(links[0]?.customerId, links[2]?.customerId);
      assert.deepEqual(
        db
          .prepare('SELECT * FROM payments')
          .all()
          .map((row) => ({ ...row })),
        [{ orderId: 1, amount: 3200, createdAt: '2026-01-01T00:00:00.000Z' }],
      );
      assert.equal(db.prepare('SELECT count(*) AS count FROM refunds').get()?.count, 0);
      assert.deepEqual(
        db
          .prepare('SELECT productId,orderId,delta,reason FROM inventory ORDER BY productId')
          .all()
          .map((row) => ({ ...row })),
        [
          { productId: 1, orderId: null, delta: 7, reason: 'opening' },
          { productId: 2, orderId: null, delta: 0, reason: 'opening' },
        ],
      );
      assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
    } finally {
      db.close();
    }
  });
}

test('migration failure rolls back schema changes and version together', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(legacySchema);
    db.exec(
      "INSERT INTO orders VALUES (1,'Ada','ada@example.com','now','Collected',-1,'key','request')",
    );
    assert.throws(() => migrate(db));
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 0);
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name = 'customers'").get()?.count,
      0,
    );
    assert.equal(
      db
        .prepare('PRAGMA table_info(orders)')
        .all()
        .some((row) => row.name === 'customerId'),
      false,
    );
    assert.equal(db.prepare('SELECT total FROM orders').get()?.total, -1);
    db.exec('UPDATE orders SET total = 100');
    migrate(db);
    assert.equal(db.prepare('SELECT amount FROM payments').get()?.amount, 100);
  } finally {
    db.close();
  }
});

test('linked customer, inventory, payment and refund accounting remains consistent', () =>
  setup((store, path) => {
    const db = new DatabaseSync(path);
    try {
      const request = { ...checkout(), email: 'ADA@example.com' };
      const first = store.checkout(request);
      assert.equal(first.paid, 0);
      assert.equal(first.refunded, 0);
      expectShopError(() => store.refund(first.id, 1), 409);
      const cancelled = store.checkout(checkout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
      store.updateOrder(cancelled.id, 'Cancelled');
      store.setStock(1, 30);
      store.setStock(1, 30);
      store.updateOrder(first.id, 'Ready');
      const collected = store.updateOrder(first.id, 'Collected');
      assert.equal(collected.paid, first.total);
      expectShopError(() => store.updateOrder(first.id, 'Collected'), 409);
      store.refund(first.id, 700);
      assert.equal(store.checkout(request).refunded, 700);
      assert.equal(store.checkout(request).paid, first.total);
      store.refund(first.id, first.total - 700);
      const refunded = store.orders().find((order) => order.id === first.id);
      assert.equal(refunded?.refunded, first.total);
      expectShopError(() => store.refund(first.id, 1), 409);
      for (const amount of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '100', null])
        expectShopError(() => store.refund(first.id, amount), 400);
      expectShopError(() => store.refund(0, 1), 400);
      expectShopError(() => store.refund(999, 1), 404);
      assert.equal(db.prepare('SELECT count(*) AS count FROM customers').get()?.count, 1);
      assert.equal(db.prepare('SELECT email FROM customers').get()?.email, 'ada@example.com');
      assert.equal(db.prepare('SELECT count(*) AS count FROM payments').get()?.count, 1);
      assert.equal(db.prepare('SELECT sum(amount) AS amount FROM refunds').get()?.amount, first.total);
      assert.equal(
        db.prepare('SELECT count(*) AS count FROM inventory WHERE reason = ?').get('adjustment')?.count,
        1,
      );
      assert.deepEqual(
        db
          .prepare('SELECT delta,reason FROM inventory WHERE orderId = ? ORDER BY id')
          .all(cancelled.id)
          .map((row) => ({ ...row })),
        [
          { delta: -2, reason: 'sale' },
          { delta: 2, reason: 'cancel' },
        ],
      );
      assert.equal(
        db
          .prepare(
            'SELECT count(*) AS count FROM products p WHERE stock != (SELECT sum(delta) FROM inventory WHERE productId = p.id)',
          )
          .get()?.count,
        0,
      );
    } finally {
      db.close();
    }
  }));

test('linked write failures roll back checkout, collection, cancellation and stock changes', () =>
  setup((store, path) => {
    const db = new DatabaseSync(path);
    try {
      db.exec(`CREATE TRIGGER fail_sale BEFORE INSERT ON inventory WHEN NEW.reason = 'sale'
        BEGIN SELECT RAISE(ABORT,'blocked sale'); END`);
      assert.throws(() => store.checkout(checkout()), /blocked sale/);
      assert.equal(store.products()[0]?.stock, 24);
      assert.equal(store.orders().length, 0);
      assert.equal(db.prepare('SELECT count(*) AS count FROM customers').get()?.count, 0);
      db.exec('DROP TRIGGER fail_sale');
      const order = store.checkout(checkout());
      db.exec(`CREATE TRIGGER fail_cancel BEFORE INSERT ON inventory WHEN NEW.reason = 'cancel'
        BEGIN SELECT RAISE(ABORT,'blocked cancel'); END`);
      assert.throws(() => store.updateOrder(order.id, 'Cancelled'), /blocked cancel/);
      assert.equal(store.products()[0]?.stock, 22);
      assert.equal(store.orders()[0]?.status, 'Received');
      db.exec(`DROP TRIGGER fail_cancel;
        CREATE TRIGGER fail_adjustment BEFORE INSERT ON inventory WHEN NEW.reason = 'adjustment'
        BEGIN SELECT RAISE(ABORT,'blocked adjustment'); END`);
      assert.throws(() => store.setStock(1, 50), /blocked adjustment/);
      assert.equal(store.products()[0]?.stock, 22);
      store.updateOrder(order.id, 'Ready');
      db.exec(`CREATE TRIGGER fail_payment BEFORE INSERT ON payments
        BEGIN SELECT RAISE(ABORT,'blocked payment'); END`);
      assert.throws(() => store.updateOrder(order.id, 'Collected'), /blocked payment/);
      assert.equal(store.orders()[0]?.status, 'Ready');
      assert.equal(store.orders()[0]?.paid, 0);
    } finally {
      db.close();
    }
  }));

test('order pages are exclusive and retries outside the latest page still return accounting', () =>
  setup((store) => {
    store.setStock(1, 200);
    const requests = Array.from({ length: 55 }, (_, index) =>
      checkout(`${index.toString(16).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, [
        { productId: 1, quantity: 1 },
      ]),
    );
    const orders = requests.map((request) => store.checkout(request));
    store.updateOrder(orders[0]!.id, 'Ready');
    store.updateOrder(orders[0]!.id, 'Collected');
    store.refund(orders[0]!.id, 100);
    assert.deepEqual(
      store.orders().map((order) => order.id),
      orders
        .slice(5)
        .reverse()
        .map((order) => order.id),
    );
    assert.deepEqual(
      store.orders(orders[5]!.id).map((order) => order.id),
      orders
        .slice(0, 5)
        .reverse()
        .map((order) => order.id),
    );
    const retry = store.checkout(requests[0]);
    assert.equal(retry.id, orders[0]!.id);
    assert.equal(retry.paid, 1600);
    assert.equal(retry.refunded, 100);
    assert.deepEqual(store.orders(orders[0]!.id), []);
    expectShopError(() => store.orders(0), 400);
    expectShopError(() => store.orders(1.5), 400);
  }));

test('checkout accepts carts larger than the original eight-product catalogue', () =>
  setup((store, path) => {
    const db = new DatabaseSync(path);
    try {
      db.exec(`INSERT INTO products VALUES (9,'Extra coffee','Origin','Medium','Notes',1200,5);
        INSERT INTO inventory (productId,delta,reason,createdAt) VALUES (9,5,'opening','2026-06-15T00:00:00.000Z')`);
      const items = store.products().map((product) => ({ productId: product.id, quantity: 1 }));
      const order = store.checkout(checkout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', items));
      assert.deepEqual(
        order.items.map((item) => item.productId),
        items.map((item) => item.productId),
      );
      assert.equal(store.products().find((product) => product.id === 9)?.stock, 4);
    } finally {
      db.close();
    }
  }));
