import express, { type ErrorRequestHandler } from 'express';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { ShopError, Store } from './store.ts';

const port = Number(process.env.PORT ?? 5173);
const origin = 'http://127.0.0.1:' + port;
const password = process.env.MERCANTILE_PASSWORD || randomBytes(12).toString('base64url');
const session = randomBytes(32).toString('hex');
mkdirSync('data', { recursive: true });
const store = new Store(process.env.MERCANTILE_DB ?? 'data/shop.sqlite');
const app = express();
const http = createServer(app);
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (req.headers.host !== new URL(origin).host) {
    res.sendStatus(403);
    return;
  }
  next();
});
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && (req.headers.origin !== origin || !req.is('application/json'))) {
      res.status(403).json({ error: 'Use the local storefront.' });
      return;
    }
    next();
  },
  express.json({ limit: '64kb' }),
);
app.get('/api/products', (_, res) => res.json(store.products()));
app.post('/api/orders', (req, res) => res.status(201).json(store.checkout(req.body)));
app.post('/api/login', (req, res) => {
  if (req.body?.password !== password) {
    res.status(401).json({ error: 'Incorrect staff password.' });
    return;
  }
  res.cookie('staff', session, { httpOnly: true, sameSite: 'strict', path: '/api/staff' }).json(true);
});
app.use('/api/staff', (req, res, next) => {
  if (!req.headers.cookie?.split(/; */).includes('staff=' + session)) {
    res.status(401).json({ error: 'Sign in to manage the shop.' });
    return;
  }
  next();
});
app.post('/api/staff/logout', (_, res) => res.clearCookie('staff', { path: '/api/staff' }).json(true));
app.get('/api/staff/orders', (req, res) => {
  const before = req.query.before;
  res.json(store.orders(before === undefined ? undefined : Number(before)));
});
app.post('/api/staff/orders/:id/refunds', (req, res) => {
  store.refund(Number(req.params.id), req.body?.amount);
  res.json(true);
});
app.patch('/api/staff/orders/:id', (req, res) =>
  res.json(store.updateOrder(Number(req.params.id), req.body?.status)),
);
app.patch('/api/staff/products/:id', (req, res) =>
  res.json(store.setStock(Number(req.params.id), req.body?.stock)),
);
app.use('/api', (_, res) => res.status(404).json({ error: 'Not found.' }));
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ShopError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error.status === 400 || error.status === 413) {
    res.status(error.status).json({ error: 'Invalid request.' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Unable to complete the request.' });
};
app.use(errors);
if (process.argv.includes('--production')) {
  app.use(express.static('dist'));
  app.get('/staff', (_, res) => res.sendFile(resolve('dist/index.html')));
} else {
  const vite = await import('vite');
  const dev = await vite.createServer({
    configLoader: 'native',
    server: { middlewareMode: true, ws: { server: http } },
  });
  app.use(dev.middlewares);
}
http.listen(port, '127.0.0.1', () => {
  console.log('Mercantile: ' + origin);
  if (!process.env.MERCANTILE_PASSWORD) console.log('Staff password for this session:', password);
});
