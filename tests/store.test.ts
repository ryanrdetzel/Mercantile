import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, ShopError } from '../server/store.ts';

function setup(run: (store: Store) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'mercantile-store-'));
  const store = new Store(join(dir, 'shop.sqlite'));
  try {
    run(store);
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
  let store = new Store(path);
  assert.equal(store.products().length, 8);
  assert.equal(store.products()[0]?.name, 'Daybreak Blend');
  assert.equal(store.products()[0]?.roast, 'Medium');
  assert.equal(store.products()[6]?.roast, 'Decaf');
  store.setStock(1, 29);
  store.close();
  store = new Store(path);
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
