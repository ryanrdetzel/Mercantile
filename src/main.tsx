import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ShoppingBag, Plus, Minus, X, Search, ChevronDown, Check, MapPin } from 'lucide-react';
import '@fontsource-variable/dm-sans/index.css';
import '@fontsource-variable/fraunces/index.css';
import './shop.css';
import type { Product, Line, Order } from '../shared.ts';
import { api, money } from './api';
import Staff from './Staff';
import CoffeeBag from './CoffeeBag';

function Modal({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section>
        <button className="close icon" aria-label="Close" onClick={close}>
          <X />
        </button>
        {children}
      </section>
    </dialog>
  );
}
const newBag = () => ({ key: crypto.randomUUID(), items: [] as Line[] });
const staff = location.pathname === '/staff';
const pickup =
  'Collect from the roastery counter between 8 am and 4 pm daily. Allow 30 minutes for packing. Orders after 3:30 pm are available the next morning.';
function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');
  const [panel, show] = useState<'bag' | 'pickup' | 'checkout' | Product | Order | null>(null);
  const [bag, setBag] = useState<ReturnType<typeof newBag>>(
    () => JSON.parse(localStorage.getItem('bag') ?? 'null') ?? newBag(),
  );
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [roast, setRoast] = useState('All coffees');
  const [query, search] = useState('');
  const [sort, setSort] = useState('Featured');
  async function refresh() {
    try {
      setProducts(await api<Product[]>('products'));
      setError('');
    } catch {
      setError('Could not load the coffees.');
    }
  }
  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  function save(next: ReturnType<typeof newBag>) {
    localStorage.setItem('bag', JSON.stringify(next));
    setBag(next);
  }
  const quantity = (id: number) => bag.items.find((i) => i.productId === id)?.quantity ?? 0;
  function change(id: number, delta: number) {
    const items = bag.items.filter((i) => i.productId !== id);
    const count = quantity(id) + delta;
    if (count > 99) {
      setIssue('Maximum 99 bags of each coffee.');
      show('bag');
      return;
    }
    if (count) items.push({ productId: id, quantity: count });
    save({ key: crypto.randomUUID(), items });
    setIssue('');
  }
  const count = bag.items.reduce((total, i) => total + i.quantity, 0);
  const selected = products.filter((p) => quantity(p.id) > 0);
  const total = selected.reduce((sum, p) => sum + quantity(p.id) * p.price, 0);
  const invalid = selected.some((p) => quantity(p.id) > p.stock) || selected.length !== bag.items.length;
  const visible = products.filter(
    (p) =>
      (roast === 'All coffees' || p.roast === roast) &&
      [p.name, p.origin, p.notes].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (sort !== 'Featured')
    visible.sort((a, b) => (sort === 'Price: low to high' ? a.price - b.price : b.price - a.price));
  async function place(form: HTMLFormElement) {
    setBusy(true);
    setIssue('');
    try {
      const order = await api<Order>('orders', { ...Object.fromEntries(new FormData(form)), ...bag });
      save(newBag());
      show(order);
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setBusy(false);
      void refresh();
    }
  }
  function add(p: Product) {
    change(p.id, 1);
    show('bag');
  }
  return (
    <>
      <header>
        <nav>
          <a href="/" className="brand">
            <img src="/sun.svg" alt="" />
            Mercantile
          </a>
          {!staff && (
            <>
              <a href="/" className="active">
                Shop coffee
              </a>
              <button onClick={() => show('pickup')}>Pickup info</button>
              <button className="primary" onClick={() => show('bag')}>
                <ShoppingBag size={18} /> Bag ({count})
              </button>
            </>
          )}
        </nav>
      </header>
      <main>
        {error && (
          <p role="alert">
            {error} <button onClick={refresh}>Retry</button>
          </p>
        )}
        {staff ? (
          <Staff products={products} refresh={refresh} />
        ) : (
          <>
            <div className="intro">
              <h1>Shop coffee</h1>
              <p>Small-batch roasts, whole bean, ready for pickup.</p>
            </div>
            <div className="toolbar">
              <div className="filters">
                {['All coffees', 'Light', 'Medium', 'Dark', 'Decaf'].map((r) => (
                  <button key={r} aria-pressed={r === roast} onClick={() => setRoast(r)}>
                    {r}
                  </button>
                ))}
              </div>
              <label className="search">
                <Search size={18} />
                <input
                  type="search"
                  aria-label="Search coffee"
                  placeholder="Search coffee"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <label className="sort">
                <select aria-label="Sort coffees" value={sort} onChange={(e) => setSort(e.target.value)}>
                  {['Featured', 'Price: low to high', 'Price: high to low'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <ChevronDown size={16} />
              </label>
            </div>
            <div className="grid">
              {visible.map((p) => (
                <article key={p.id}>
                  <button className="product" onClick={() => show(p)}>
                    <span className={'picture tone' + (p.id % 4)}>
                      <CoffeeBag id={p.id} />
                      <span className="roast">{p.roast}</span>
                    </span>
                    <span className="row">
                      <strong>{p.name}</strong>
                      {money(p.price)}
                    </span>
                  </button>
                  <p>{p.notes}</p>
                  <div className="row">
                    <small>Whole bean · 12 oz</small>
                    <button className="add" disabled={quantity(p.id) >= p.stock} onClick={() => add(p)}>
                      {p.stock === 0 ? (
                        'Sold out'
                      ) : quantity(p.id) >= p.stock ? (
                        'All in bag'
                      ) : (
                        <>
                          <Plus size={16} /> Add to bag
                        </>
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {products.length > 0 && !visible.length && (
              <section>
                <h2>No coffees found</h2>
                <button
                  className="add"
                  onClick={() => {
                    search('');
                    setRoast('All coffees');
                  }}
                >
                  Clear filters
                </button>
              </section>
            )}
          </>
        )}
      </main>
      <footer>
        <span>Mercantile Coffee Roasters</span>
        <a href={staff ? '/' : '/staff'}>{staff ? 'Shop coffee' : 'Staff sign in'}</a>
      </footer>
      {panel && (
        <Modal
          close={() => {
            if (!busy) {
              show(null);
              setIssue('');
            }
          }}
        >
          {panel === 'pickup' ? (
            <>
              <MapPin />
              <h2 id="title">Roastery pickup</h2>
              <p>{pickup}</p>
              <p>Bring your order number and pay at the counter.</p>
            </>
          ) : panel === 'bag' || panel === 'checkout' ? (
            <>
              <h2 id="title">{panel === 'bag' ? 'Your bag' : 'Checkout'}</h2>
              {panel === 'bag' && issue && <p role="alert">{issue}</p>}
              {!count ? (
                <p>Your bag is empty.</p>
              ) : (
                <>
                  {selected.map((p) => (
                    <div className="line" key={p.id}>
                      <div>
                        <strong>{p.name}</strong>
                        <p>
                          {quantity(p.id)} × {money(p.price)}
                        </p>
                        {quantity(p.id) > p.stock && <p role="alert">Only {p.stock} left.</p>}
                      </div>
                      {panel === 'bag' && (
                        <div className="stepper">
                          <button aria-label={'Remove one ' + p.name} onClick={() => change(p.id, -1)}>
                            <Minus size={16} />
                          </button>
                          {quantity(p.id)}
                          <button
                            aria-label={'Add one ' + p.name}
                            disabled={quantity(p.id) >= p.stock}
                            onClick={() => change(p.id, 1)}
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      )}
                      {money(p.price * quantity(p.id))}
                    </div>
                  ))}
                  <div className="row total">
                    Total <strong>{money(total)}</strong>
                  </div>
                  {panel === 'bag' ? (
                    <button className="primary wide" disabled={invalid} onClick={() => show('checkout')}>
                      Checkout
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void place(e.currentTarget);
                      }}
                    >
                      <label>
                        Pickup name
                        <input name="name" required maxLength={80} autoComplete="name" />
                      </label>
                      <label>
                        Email
                        <input type="email" name="email" required maxLength={200} autoComplete="email" />
                      </label>
                      <p>{pickup}</p>
                      {issue && <p role="alert">{issue}</p>}
                      <button className="primary wide" disabled={busy || invalid}>
                        {busy ? 'Placing order…' : 'Place order · Pay at pickup'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => show('bag')}>
                        Back to bag
                      </button>
                    </form>
                  )}
                </>
              )}
            </>
          ) : 'items' in panel ? (
            <>
              <Check />
              <h2 id="title">Order #{panel.id} received</h2>
              <p>
                Thanks, {panel.name}. Pay {money(panel.total)} at pickup.
              </p>
              <p>{pickup}</p>
            </>
          ) : (
            <>
              <div className={'picture tone' + (panel.id % 4)}>
                <CoffeeBag id={panel.id} />
              </div>
              <h2 id="title">{panel.name}</h2>
              <p>
                {panel.origin} · {panel.roast} · 12 oz whole bean
              </p>
              <p>{panel.notes}</p>
              <button
                className="primary wide"
                disabled={quantity(panel.id) >= panel.stock}
                onClick={() => add(panel)}
              >
                {panel.stock
                  ? quantity(panel.id) >= panel.stock
                    ? 'All in bag'
                    : 'Add to bag · ' + money(panel.price)
                  : 'Sold out'}
              </button>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
