# Mercantile

Mercantile is a local coffee storefront for pickup orders. Shoppers can filter eight coffees by roast, search tasting notes, and place an order with a name and email. Staff can mark orders ready or collected, cancel orders, and adjust stock. Cancelling an order returns its bags to inventory.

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
