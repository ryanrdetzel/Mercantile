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
  const [cursor, setCursor] = useState<number>();
  const [end, setEnd] = useState(false);
  async function load(before?: number) {
    const page = await api<Order[]>('staff/orders' + (before ? '?before=' + before : ''));
    setOrders(page);
    setCursor(before);
    setEnd(page.length < 50);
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
      await load(action ? cursor : undefined);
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
                  {o.paid > 0 && (
                    <div>
                      Paid {money(o.paid)} · Refunded {money(o.refunded)} · Net{' '}
                      {money(o.paid - o.refunded)}
                    </div>
                  )}
                  {o.paid > o.refunded && (
                    <form
                      className="line"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const amount = Math.round(Number(new FormData(form).get('amount')) * 100);
                        if (
                          !confirm(
                            'Record a cash refund of ' + money(amount) + ' for order #' + o.id + '?',
                          )
                        )
                          return;
                        const button = form.querySelector('button')!;
                        button.disabled = true;
                        await act(
                          () => api('staff/orders/' + o.id + '/refunds', { amount }),
                          'Refund recorded.',
                        );
                        form.reset();
                        button.disabled = false;
                      }}
                    >
                      <label>
                        Refund in dollars
                        <input
                          type="number"
                          name="amount"
                          min="0.01"
                          max={(o.paid - o.refunded) / 100}
                          step="0.01"
                          required
                        />
                      </label>
                      <button className="add">Record refund</button>
                    </form>
                  )}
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
            <p>{cursor ? 'No older orders.' : 'No pickup orders yet.'}</p>
          )}
          {!stock && (
            <div className="row">
              {cursor && <button onClick={() => act()}>Latest orders</button>}
              {!end && (
                <button onClick={() => load(orders.at(-1)?.id).catch((e) => setIssue(e.message))}>
                  Older orders
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
