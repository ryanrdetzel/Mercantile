import { DatabaseSync } from 'node:sqlite';
import type { Order, Product } from '../shared.ts';
import { initialize } from './database.ts';
import type { profiles } from './seed.ts';

type OrderStatus = Order['status'];

export class ShopError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ShopError';
  }
}

function bad(message: string): never {
  throw new ShopError(message, 400);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type StoredOrderKey = { id: number; request: string };

export class Store {
  private db: DatabaseSync;
  private dataVersion = -1;
  private legacyKeys = new Map<string, StoredOrderKey[]>();

  constructor(path: string, profile: keyof typeof profiles = 'standard') {
    this.db = new DatabaseSync(path);
    try {
      initialize(this.db, profile);
      this.refreshLegacyKeys();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  private refreshLegacyKeys(): void {
    const { data_version: version } = this.db.prepare('PRAGMA data_version').get() as {
      data_version: number;
    };
    const rows = this.db
      .prepare('SELECT id,key,request FROM orders WHERE key != lower(key)')
      .all() as unknown as { id: number; key: string; request: string }[];
    const legacyKeys = new Map<string, StoredOrderKey[]>();
    for (const row of rows) {
      const canonicalKey = row.key.toLowerCase();
      const matches = legacyKeys.get(canonicalKey);
      const entry = { id: row.id, request: row.request };
      if (matches) matches.push(entry);
      else legacyKeys.set(canonicalKey, [entry]);
    }
    this.legacyKeys = legacyKeys;
    this.dataVersion = version;
  }

  private syncLegacyKeys(): void {
    const { data_version: version } = this.db.prepare('PRAGMA data_version').get() as {
      data_version: number;
    };
    if (version !== this.dataVersion) this.refreshLegacyKeys();
  }

  products(): Product[] {
    return this.db
      .prepare('SELECT id,name,origin,roast,notes,price,stock FROM products ORDER BY id')
      .all() as unknown as Product[];
  }

  orders(before?: number): Order[] {
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1))
      bad('Invalid order cursor');
    return this.readOrders(undefined, before);
  }

  private readOrders(id?: number, before?: number): Order[] {
    const query = this.db.prepare(
      `SELECT id,name,email,createdAt,status,total,
        coalesce((SELECT amount FROM payments WHERE orderId = orders.id),0) AS paid,
        coalesce((SELECT sum(amount) FROM refunds WHERE orderId = orders.id),0) AS refunded
      FROM orders ` +
        (id !== undefined
          ? 'WHERE id = ?'
          : before !== undefined
            ? 'WHERE id < ? ORDER BY id DESC LIMIT 50'
            : 'ORDER BY id DESC LIMIT 50'),
    );
    const parameter = id ?? before;
    const rows = (parameter === undefined ? query.all() : query.all(parameter)) as unknown as Order[];
    const items = this.db.prepare(
      'SELECT productId,quantity,name,price FROM order_items WHERE orderId = ? ORDER BY rowid',
    );
    return rows.map((order) => ({
      ...order,
      items: (items.all(order.id) as unknown as Order['items']).map((item) => ({ ...item })),
    }));
  }

  checkout(input: unknown): Order {
    if (!isRecord(input)) bad('Invalid checkout');
    const { name, email, items, key } = input;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) bad('Invalid name');
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      bad('Invalid email');
    if (
      typeof key !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)
    )
      bad('Invalid idempotency key');
    if (!Array.isArray(items) || items.length < 1 || items.length > 1000) bad('Invalid items');
    const quantities = new Map<number, number>();
    for (const line of items) {
      if (!isRecord(line)) bad('Invalid item');
      const { productId, quantity } = line;
      if (
        typeof productId !== 'number' ||
        !Number.isSafeInteger(productId) ||
        productId < 1 ||
        typeof quantity !== 'number' ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 99 ||
        quantities.has(productId)
      )
        bad('Invalid item');
      quantities.set(productId, quantity);
    }
    const canonical = JSON.stringify({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      items: [...quantities].sort(([a], [b]) => a - b),
    });
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.syncLegacyKeys();
      const normalizedKey = key.toLowerCase();
      const indexed = this.db
        .prepare('SELECT id,request FROM orders WHERE key = ?')
        .get(normalizedKey) as StoredOrderKey | undefined;
      const legacy = this.legacyKeys.get(normalizedKey) ?? [];
      if ((indexed ? 1 : 0) + legacy.length > 1)
        throw new ShopError('Ambiguous idempotency key', 409);
      const existing = indexed ?? legacy[0];
      if (existing) {
        if (existing.request !== canonical) throw new ShopError('Idempotency key conflict', 409);
        const [order] = this.readOrders(existing.id);
        if (!order) throw new Error('Stored order missing');
        this.db.exec('COMMIT');
        return order;
      }
      const productQuery = this.db.prepare('SELECT id,name,price,stock FROM products WHERE id = ?');
      const snapshots: Order['items'] = [];
      let total = 0;
      for (const [productId, quantity] of quantities) {
        const product = productQuery.get(productId) as
          { id: number; name: string; price: number; stock: number } | undefined;
        if (!product) bad('Product not found');
        if (product.stock < quantity) throw new ShopError(`Insufficient stock for ${product.name}`, 409);
        total += product.price * quantity;
        snapshots.push({ productId, quantity, name: product.name, price: product.price });
      }
      const now = new Date().toISOString();
      const customerEmail = email.trim().toLowerCase();
      this.db
        .prepare('INSERT INTO customers (name,email) VALUES (?,?) ON CONFLICT(email) DO NOTHING')
        .run(name.trim(), customerEmail);
      const customer = this.db
        .prepare('SELECT id FROM customers WHERE email = ?')
        .get(customerEmail) as { id: number };
      const result = this.db
        .prepare(
          "INSERT INTO orders (name,email,createdAt,status,total,key,request,customerId) VALUES (?,?,?,'Received',?,?,?,?)",
        )
        .run(name.trim(), customerEmail, now, total, key, canonical, customer.id);
      const id = Number(result.lastInsertRowid);
      const insertItem = this.db.prepare(
        'INSERT INTO order_items (orderId,productId,quantity,name,price) VALUES (?,?,?,?,?)',
      );
      const deduct = this.db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
      const movement = this.db.prepare(
        "INSERT INTO inventory (productId,orderId,delta,reason,createdAt) VALUES (?,?,?,'sale',?)",
      );
      for (const line of snapshots) {
        insertItem.run(id, line.productId, line.quantity, line.name, line.price);
        deduct.run(line.quantity, line.productId);
        movement.run(line.productId, id, -line.quantity, now);
      }
      this.db.exec('COMMIT');
      if (key !== normalizedKey) {
        const entry = { id, request: canonical };
        const matches = this.legacyKeys.get(normalizedKey);
        if (matches) matches.push(entry);
        else this.legacyKeys.set(normalizedKey, [entry]);
      }
      return {
        id,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        createdAt: now,
        status: 'Received',
        total,
        paid: 0,
        refunded: 0,
        items: snapshots,
      };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  updateOrder(id: number, status: unknown): Order {
    if (!Number.isSafeInteger(id) || id < 1) bad('Invalid order id');
    const allowed: OrderStatus[] = ['Ready', 'Collected', 'Cancelled'];
    if (typeof status !== 'string' || !allowed.includes(status as OrderStatus)) bad('Invalid status');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT id,status FROM orders WHERE id = ?').get(id) as
        { id: number; status: OrderStatus } | undefined;
      if (!row) throw new ShopError('Order not found', 404);
      const next = status as OrderStatus;
      const valid =
        (row.status === 'Received' && (next === 'Ready' || next === 'Cancelled')) ||
        (row.status === 'Ready' && (next === 'Collected' || next === 'Cancelled'));
      if (!valid) throw new ShopError('Invalid order transition', 409);
      this.db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(next, id);
      const now = new Date().toISOString();
      if (next === 'Collected') {
        this.db
          .prepare(
            'INSERT INTO payments (orderId,amount,createdAt) SELECT id,total,? FROM orders WHERE id = ?',
          )
          .run(now, id);
      }
      if (next === 'Cancelled') {
        this.db
          .prepare(
            'UPDATE products SET stock = stock + (SELECT quantity FROM order_items WHERE orderId = ? AND productId = products.id) WHERE id IN (SELECT productId FROM order_items WHERE orderId = ?)',
          )
          .run(id, id);
        this.db
          .prepare(
            `INSERT INTO inventory (productId,orderId,delta,reason,createdAt)
           SELECT productId,orderId,quantity,'cancel',? FROM order_items WHERE orderId = ?`,
          )
          .run(now, id);
      }
      const [order] = this.readOrders(id);
      if (!order) throw new Error('Stored order missing');
      this.db.exec('COMMIT');
      return order;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  setStock(id: number, stock: unknown): Product {
    if (!Number.isSafeInteger(id) || id < 1) bad('Invalid product id');
    if (!Number.isSafeInteger(stock) || (stock as number) < 0 || (stock as number) > 9999)
      bad('Invalid stock');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const product = this.db
        .prepare('SELECT id,name,origin,roast,notes,price,stock FROM products WHERE id = ?')
        .get(id) as unknown as Product | undefined;
      if (!product) throw new ShopError('Product not found', 404);
      const delta = (stock as number) - product.stock;
      if (delta !== 0) {
        this.db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stock as number, id);
        this.db
          .prepare(
            "INSERT INTO inventory (productId,orderId,delta,reason,createdAt) VALUES (?,NULL,?,'adjustment',?)",
          )
          .run(id, delta, new Date().toISOString());
      }
      this.db.exec('COMMIT');
      return { ...product, stock: stock as number };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  refund(id: number, amount: unknown): void {
    if (!Number.isSafeInteger(id) || id < 1) bad('Invalid order id');
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0)
      bad('Invalid refund amount');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const order = this.db
        .prepare(
          `SELECT coalesce((SELECT amount FROM payments WHERE orderId = orders.id),0) -
          coalesce((SELECT sum(amount) FROM refunds WHERE orderId = orders.id),0) AS remaining
         FROM orders WHERE id = ?`,
        )
        .get(id) as { remaining: number } | undefined;
      if (!order) throw new ShopError('Order not found', 404);
      if (amount > order.remaining) throw new ShopError('Refund exceeds remaining payment', 409);
      this.db
        .prepare('INSERT INTO refunds (orderId,amount,createdAt) VALUES (?,?,?)')
        .run(id, amount, new Date().toISOString());
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
