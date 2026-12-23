import { DatabaseSync } from 'node:sqlite';
import { coffees } from './catalog.ts';

export const profiles = {
  minimal: { products: 8, customers: 0, orders: 0 },
  standard: { products: 24, customers: 50, orders: 200 },
  established: { products: 100, customers: 2500, orders: 15000 },
  large: { products: 1000, customers: 50000, orders: 500000 },
} as const;

export type SeedOptions = {
  profile: keyof typeof profiles;
  seed: number;
  date: string;
};

export const defaults: SeedOptions = { profile: 'standard', seed: 48291, date: '2026-06-15' };

function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const firstNames = [
  'Avery',
  'Jordan',
  'Morgan',
  'Riley',
  'Casey',
  'Taylor',
  'Jamie',
  'Quinn',
  'Cameron',
  'Drew',
  'Alex',
  'Sam',
  'Robin',
  'Rowan',
  'Kai',
  'Maya',
  'Nina',
  'Leo',
  'Elliot',
  'Sofia',
];
const lastNames = [
  'Bennett',
  'Kim',
  'Patel',
  'Morgan',
  'Reed',
  'Chen',
  'Rivera',
  'Brooks',
  'Foster',
  'Nguyen',
  'Shah',
  'Wright',
  'Carter',
  'Hayes',
  'Park',
  'Sullivan',
  'Diaz',
  'Price',
  'Cole',
  'Turner',
];

export function seedData(db: DatabaseSync, options: SeedOptions): void {
  const counts = profiles[options.profile];
  const random = generator(options.seed);
  const productCount = counts.products;
  const products = Array.from({ length: productCount }, (_, index) => {
    const base = coffees[index % coffees.length]!;
    const cycle = Math.floor(index / coffees.length);
    const id = index + 1;
    if (!cycle) return base;
    const lots = [
      'Sierra Azul',
      'Sidama',
      'Midnight Bloom',
      'El Mirador',
      'Mount Kenya',
      'La Esperanza',
      'Cauca Decaf',
      'Dusk Decaf',
      'Solstice',
      'Yirgacheffe',
      'Campfire',
      'Las Flores',
      'Nyeri',
      'Antigua',
      'Valle Decaf',
      'Moonlight Decaf',
    ];
    const lot = index - coffees.length;
    const name =
      lots[lot % lots.length] +
      (lot >= lots.length ? ' · Lot ' + (1 + Math.floor(lot / lots.length)) : '');
    return { ...base, id, name, price: base.price + 50 * (cycle % 9) };
  });

  const insertProduct = db.prepare(
    'INSERT INTO products (id,name,origin,roast,notes,price,stock) VALUES (?,?,?,?,?,?,?)',
  );
  const insertInventory = db.prepare(
    "INSERT INTO inventory (productId,orderId,delta,reason,createdAt) VALUES (?,NULL,?,'opening',?)",
  );
  const end = Date.parse(`${options.date}T18:00:00Z`);
  const start = end - 730 * 86400000;
  for (const p of products) {
    insertProduct.run(p.id, p.name, p.origin, p.roast, p.notes, p.price, p.stock);
    insertInventory.run(p.id, p.stock, new Date(start).toISOString());
  }

  const insertCustomer = db.prepare('INSERT INTO customers (id,name,email) VALUES (?,?,?)');
  for (let i = 0; i < counts.customers; i++) {
    const name = `${firstNames[Math.floor(random() * firstNames.length)]} ${lastNames[Math.floor(random() * lastNames.length)]}`;
    insertCustomer.run(i + 1, name, `customer${i + 1}@example.com`);
  }

  const insertOrder =
    db.prepare(`INSERT INTO orders (id,customerId,name,email,status,total,createdAt,key,request)
    SELECT ?,id,name,email,?,?,?,?,? FROM customers WHERE id=?`);
  const insertItem = db.prepare(
    'INSERT INTO order_items (orderId,productId,quantity,name,price) VALUES (?,?,?,?,?)',
  );
  const insertPayment = db.prepare('INSERT INTO payments (orderId,amount,createdAt) VALUES (?,?,?)');
  const insertRefund = db.prepare('INSERT INTO refunds (id,orderId,amount,createdAt) VALUES (?,?,?,?)');
  const insertSale = db.prepare(
    "INSERT INTO inventory (productId,orderId,delta,reason,createdAt) VALUES (?,?,?,'sale',?)",
  );
  const insertRestore = db.prepare(
    "INSERT INTO inventory (productId,orderId,delta,reason,createdAt) VALUES (?,?,?,'cancel',?)",
  );
  const stock = new Array(productCount).fill(0);

  for (let id = 1; id <= counts.orders; id++) {
    const createdAt = new Date(start + Math.floor(((end - start) * id) / counts.orders)).toISOString();
    const customerId = 1 + Math.floor(random() * counts.customers);
    const n = 1 + Math.floor(random() * Math.min(3, productCount));
    const selected: number[] = [];
    while (selected.length < n) {
      const candidate = Math.floor(random() * productCount);
      if (!selected.includes(candidate)) selected.push(candidate);
    }
    let total = 0;
    const items: { index: number; quantity: number }[] = [];
    for (const index of selected) {
      const quantity = 1 + Math.floor(random() * 3);
      const p = products[index]!;
      total += p.price * quantity;
      items.push({ index, quantity });
    }
    const roll = random();
    const status =
      id === counts.orders
        ? 'Received'
        : id === counts.orders - 1
          ? 'Ready'
          : id > 2 && roll < 0.1
            ? 'Cancelled'
            : 'Collected';
    const key = `${options.seed.toString(16).padStart(8, '0')}-0000-4000-8000-${id.toString(16).padStart(12, '0')}`;
    insertOrder.run(
      id,
      status,
      total,
      createdAt,
      key,
      JSON.stringify({ customerId, items: items.map((i) => [i.index + 1, i.quantity]) }),
      customerId,
    );
    for (const item of items) {
      const p = products[item.index]!;
      insertItem.run(id, p.id, item.quantity, p.name, p.price);
      const delta = item.quantity;
      insertSale.run(p.id, id, -delta, createdAt);
      if (status !== 'Cancelled') stock[item.index] += delta;
      if (status === 'Cancelled') insertRestore.run(p.id, id, delta, createdAt);
    }
    if (status === 'Collected') {
      insertPayment.run(id, total, createdAt);
      if (id <= 2 || random() < 0.08) {
        const amount =
          id === 1 || (id !== 2 && random() < 0.5) ? Math.floor(total * (0.2 + random() * 0.6)) : total;
        insertRefund.run(id, id, amount, createdAt);
      }
    }
  }
  // Opening entries were inserted first, in product order, in an empty ledger.
  const opening = db.prepare("UPDATE inventory SET delta=delta+? WHERE id=? AND reason='opening'");
  for (const p of products) opening.run(stock[p.id - 1], p.id);
}
