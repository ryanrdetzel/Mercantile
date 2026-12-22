import { DatabaseSync } from 'node:sqlite';
import type { Order, Product } from '../shared.ts';

type OrderStatus = Order['status'];

export class ShopError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ShopError';
  }
}

const seeds: Product[] = [
  {
    id: 1,
    name: 'Daybreak Blend',
    origin: 'Brazil & Guatemala',
    roast: 'Medium',
    notes: 'Milk chocolate, almond, honey',
    price: 1600,
    stock: 24,
  },
  {
    id: 2,
    name: 'Ethiopia Guji',
    origin: 'Guji, Ethiopia',
    roast: 'Light',
    notes: 'Blueberry, jasmine, bergamot',
    price: 2100,
    stock: 18,
  },
  {
    id: 3,
    name: 'Nightfall',
    origin: 'Sumatra, Indonesia',
    roast: 'Dark',
    notes: 'Dark chocolate, cedar, molasses',
    price: 1700,
    stock: 20,
  },
  {
    id: 4,
    name: 'Colombia Huila',
    origin: 'Huila, Colombia',
    roast: 'Medium',
    notes: 'Caramel, red apple, cocoa',
    price: 1900,
    stock: 16,
  },
  {
    id: 5,
    name: 'Kenya Kirinyaga',
    origin: 'Kirinyaga, Kenya',
    roast: 'Light',
    notes: 'Blackcurrant, citrus, hibiscus',
    price: 2300,
    stock: 12,
  },
  {
    id: 6,
    name: 'Guatemala Huehuetenango',
    origin: 'Huehuetenango, Guatemala',
    roast: 'Medium',
    notes: 'Toffee, orange, hazelnut',
    price: 2000,
    stock: 15,
  },
  {
    id: 7,
    name: 'Evening Decaf',
    origin: 'Cauca, Colombia',
    roast: 'Decaf',
    notes: 'Brown sugar, plum, cocoa',
    price: 1800,
    stock: 14,
  },
  {
    id: 8,
    name: 'House Decaf',
    origin: 'Brazil, Colombia',
    roast: 'Decaf',
    notes: 'Chocolate, walnut, caramel',
    price: 1600,
    stock: 11,
  },
];

function bad(message: string): never {
  throw new ShopError(message, 400);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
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
    `);
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number };
    if (count.count === 0) {
      const insert = this.db.prepare(
        'INSERT INTO products (id,name,origin,roast,notes,price,stock) VALUES (?,?,?,?,?,?,?)',
      );
      for (const product of seeds)
        insert.run(
          product.id,
          product.name,
          product.origin,
          product.roast,
          product.notes,
          product.price,
          product.stock,
        );
    }
  }

  products(): Product[] {
    return this.db
      .prepare('SELECT id,name,origin,roast,notes,price,stock FROM products ORDER BY id')
      .all() as unknown as Product[];
  }

  orders(): Order[] {
    return this.readOrders();
  }

  private readOrders(id?: number): Order[] {
    const query = this.db.prepare(
      'SELECT id,name,email,createdAt,status,total FROM orders ' +
        (id === undefined ? 'ORDER BY id DESC' : 'WHERE id = ?'),
    );
    const rows = (id === undefined ? query.all() : query.all(id)) as unknown as Order[];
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
    if (!Array.isArray(items) || items.length < 1 || items.length > 8) bad('Invalid items');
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
      const existing = this.db.prepare('SELECT id,request FROM orders WHERE key = ?').get(key) as
        { id: number; request: string } | undefined;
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
      for (const line of snapshots)
        this.db
          .prepare('UPDATE products SET stock = stock - ? WHERE id = ?')
          .run(line.quantity, line.productId);
      const now = new Date().toISOString();
      const result = this.db
        .prepare(
          "INSERT INTO orders (name,email,createdAt,status,total,key,request) VALUES (?,?,?,'Received',?,?,?)",
        )
        .run(name.trim(), email.trim().toLowerCase(), now, total, key, canonical);
      const id = Number(result.lastInsertRowid);
      const insertItem = this.db.prepare(
        'INSERT INTO order_items (orderId,productId,quantity,name,price) VALUES (?,?,?,?,?)',
      );
      for (const line of snapshots)
        insertItem.run(id, line.productId, line.quantity, line.name, line.price);
      this.db.exec('COMMIT');
      return {
        id,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        createdAt: now,
        status: 'Received',
        total,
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
      if (next === 'Cancelled') {
        this.db
          .prepare(
            'UPDATE products SET stock = stock + (SELECT quantity FROM order_items WHERE orderId = ? AND productId = products.id) WHERE id IN (SELECT productId FROM order_items WHERE orderId = ?)',
          )
          .run(id, id);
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
    const result = this.db
      .prepare('UPDATE products SET stock = ? WHERE id = ?')
      .run(stock as number, id);
    if (result.changes === 0) throw new ShopError('Product not found', 404);
    return this.db
      .prepare('SELECT id,name,origin,roast,notes,price,stock FROM products WHERE id = ?')
      .get(id) as unknown as Product;
  }

  close(): void {
    this.db.close();
  }
}
