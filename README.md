# Mercantile

Mercantile is a local coffee storefront for pickup orders. Shoppers can filter coffees by roast, search tasting notes, and place an order with a name and email. Staff can mark orders ready or collected, cancel orders, and adjust stock. Cancelling an order returns its bags to inventory. Collection records payment in full. Staff can record full or partial cash refunds without restocking. No money moves electronically.

## Run locally

Use Node.js 24.22.1 or newer and pnpm 11.4.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [the shop](http://127.0.0.1:5173/) and place a pickup order. Then open [the staff page](http://127.0.0.1:5173/staff) and sign in with the password printed in the terminal. Use `127.0.0.1`, not `localhost`: the server checks the host and origin.

The first run creates `data/shop.sqlite`. Orders and stock survive restarts; staff sessions do not. To try the shop without saving orders, run `MERCANTILE_DB=:memory: pnpm dev`.

| Environment variable | Default |
| --- | --- |
| `PORT` | `5173` |
| `MERCANTILE_DB` | `data/shop.sqlite` |
| `MERCANTILE_PASSWORD` | A new random staff password at each startup |

## Local data

Startup migrates existing databases without replacing orders or stock. A new shop starts with `standard` data. Earlier databases start their inventory ledger at the balance observed during migration; collected orders count as paid at their original total.

| Profile | Coffees | Customers | Orders |
| --- | ---: | ---: | ---: |
| minimal | 8 | 0 | 0 |
| standard | 24 | 50 | 200 |
| established | 100 | 2,500 | 15,000 |
| large | 1,000 | 50,000 | 500,000 |

To use a separate database, set `MERCANTILE_DB` before running the commands and starting the server:

```sh
export MERCANTILE_DB=data/local.sqlite
pnpm db:init
pnpm db:seed --profile standard --seed 48291 --date 2026-06-15
pnpm db:check
pnpm dev
```

`db:init` applies schema migrations only. `db:seed` also initializes missing tables but refuses to overwrite existing data. The profile, unsigned 32-bit seed and UTC reference date above are the defaults. The reference date ends the generated history; it does not change the live clock. `db:check` checks relationships, totals, payments, refunds and inventory without changing the file.

To replace **all shop data**, stop the server, back up the file and run `pnpm db:reset --profile minimal --confirm`. Reset uses the same seed and date options. Clear any existing browser bag when changing shops. Keep database files private and out of Git.

## Build and test

Express serves the React client through Vite in development. To serve the compiled client locally, run `pnpm build` followed by `pnpm start`. Both modes listen only on the loopback interface.

```sh
pnpm check                            # TypeScript
pnpm test                             # SQLite and order rules
pnpm exec playwright install chromium # Once per browser version
pnpm test:e2e                         # Mobile checkout and staff workflow
```

The browser test starts a separate server with an in-memory database on port 5367.

## License

[MIT](LICENSE) © 2026 Ryan Detzel
