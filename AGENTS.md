# Working on Mercantile

Use Node.js 24.22.1 and pnpm 11.4.0. Install with `pnpm install --frozen-lockfile`.

## Where changes belong

- `src/main.tsx` owns the storefront, bag, and checkout. `src/Staff.tsx` owns order fulfillment and inventory. Keep HTTP calls in `src/api.ts` and shared types in `shared.ts`.
- `server/index.ts` owns Express routes, staff authentication, and serving Vite or `dist/`. Keep the loopback binding, host and origin checks, and staff route protection intact.
- `server/store.ts` owns SQLite, validation, and order transitions. Compute prices on the server in integer cents. Keep stock deductions atomic with order creation. Retrying the same checkout must not deduct stock twice; cancellation must restore it only once.

## Verification

- Run `pnpm check` for TypeScript changes. `pnpm build` includes this check and builds the client.
- Run `pnpm test` for store changes. Use temporary databases, never `data/shop.sqlite`.
- Run `pnpm test:e2e` for storefront, staff, or HTTP changes. Playwright starts its own server on port 5367 with an in-memory database. Install Chromium once with `pnpm exec playwright install chromium`.

Keep customer data, passwords, generated builds, and test reports out of Git.
