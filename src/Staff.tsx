import { useEffect, useState } from 'react';
import type { Product, Order } from '../shared.ts';
import { api, money } from './api';
export default function Staff({
  products,
  refresh,
}: {
  products: Product[];
  refresh: () => Promise<void>;
}) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [issue, setIssue] = useState('');
  const [stock, setStock] = useState(false);
  const [notice, say] = useState('');
  async function load() {
    setOrders(await api<Order[]>('staff/orders'));
    await refresh();
  }
  useEffect(() => {
    void load().catch(() => setOrders(null));
  }, []);
  async function act(action?: () => Promise<unknown>, message = '') {
    setIssue('');
    say('');
    try {
      await action?.();
      await load();
      say(message);
    } catch (e) {
      setIssue((e as Error).message);
    }
  }
  return (
    <section className="staff">
      <h1>{orders ? 'Roastery' : 'Staff sign in'}</h1>
      {issue && <p role="alert">{issue}</p>}
      <p role="status">{notice}</p>
      {!orders ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const password = new FormData(e.currentTarget).get('password');
            void act(() => api('login', { password }));
          }}
        >
          <label>
            Staff password
            <input type="password" name="password" autoComplete="current-password" required />
          </label>
          <button className="primary">Sign in</button>
        </form>
      ) : (
        <>
          <div className="toolbar">
            <div className="filters">
              <button
                aria-pressed={!stock}
                onClick={() => {
                  setStock(false);
                  say('');
                }}
              >
                Orders
              </button>
              <button aria-pressed={stock} onClick={() => setStock(true)}>
                Inventory
              </button>
            </div>
            <button onClick={() => act()}>Refresh</button>
            <button
              onClick={async () => {
                await api('staff/logout', {});
                location.reload();
              }}
            >
              Sign out
            </button>
          </div>
          {stock ? (
            products.map((p) => (
              <form
                key={p.id + ':' + p.stock}
                className="line"
                onSubmit={(e) => {
                  e.preventDefault();
                  const stock = Number(new FormData(e.currentTarget).get('stock'));
                  void act(
                    () => api('staff/products/' + p.id, { stock }, 'PATCH'),
                    p.name + ' inventory saved.',
                  );
                }}
              >
                <label>
                  {p.name}
                  <input type="number" name="stock" min="0" max="9999" required defaultValue={p.stock} />
                </label>
                <button className="add">Save</button>
              </form>
            ))
          ) : orders.length ? (
            orders.map((o) => {
              function update(status: Order['status']) {
                void act(() => api('staff/orders/' + o.id, { status }, 'PATCH'));
              }
              return (
                <article className="order" key={o.id}>
                  <div className="row">
                    <strong>
                      #{o.id} · {o.name}
                    </strong>
                    {o.status}
                  </div>
                  <p>
                    {o.email} · {new Date(o.createdAt).toLocaleString()}
                  </p>
                  {o.items.map((i) => (
                    <div className="row" key={i.productId}>
                      {i.quantity} × {i.name}
                      <span>{money(i.price * i.quantity)}</span>
                    </div>
                  ))}
                  <strong>Total {money(o.total)}</strong>
                  {(o.status === 'Received' || o.status === 'Ready') && (
                    <div className="row">
                      <button
                        className="primary"
                        onClick={() => update(o.status === 'Received' ? 'Ready' : 'Collected')}
                      >
                        {o.status === 'Received' ? 'Mark ready' : 'Mark collected'}
                      </button>
                      <button
                        onClick={() => {
                          if (confirm('Cancel this order and return the bags to stock?'))
                            update('Cancelled');
                        }}
                      >
                        Cancel order
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          ) : (
            <p>No pickup orders yet.</p>
          )}
        </>
      )}
    </section>
  );
}
