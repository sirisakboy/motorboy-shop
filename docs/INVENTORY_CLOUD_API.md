# Inventory Cloud API

This API is the first server-side step toward one shared stock ledger across shop devices.

## Authentication (fail closed)

Configure these Cloudflare Pages secrets before enabling the client integration:

- `SHOP_INVENTORY_PIN`: owner PIN, at least 8 characters.
- `SHOP_INVENTORY_SESSION_SECRET`: random secret, at least 32 characters.

The PIN is sent only to `POST /api/inventory/login`. A successful login issues a 12-hour HttpOnly, Secure, SameSite=Lax cookie scoped to `/api/inventory`. Login attempts are rate-limited. The PIN and session signing secret must never be included in Vite variables, browser code, APK assets, or Git.

Without both secrets, login and inventory routes fail closed. No production secret is configured by this change.

## Routes

- `POST /api/inventory/login` — owner PIN login.
- `DELETE /api/inventory/login` — clear the session cookie.
- `GET /api/inventory?limit=100&cursor=<updatedAt>` — authenticated inventory read.
- `POST /api/inventory/items` — authenticated create/update with optimistic `expectedVersion`.

POST body uses THB values in the same whole-baht unit currently used by the inventory UI. A known purchase cost is required before positive stock receipt. Selling price must be greater than or equal to known cost. Unknown costs remain NULL; no derived 70% cost is accepted.

A stock delta is recorded in `inventory_stock_movements` and the item/audit changes are batched. Optimistic version checks reject stale concurrent edits. Clients must use a stable `idempotencyKey` per stock operation and handle HTTP 409 by reloading the latest item.

## Rollout gates

- This PR adds protected APIs only. It does not yet switch `useInventory` from localStorage to D1.
- Existing localStorage and Dexie records are preserved and are not auto-imported.
- Do not enable client writes or import legacy stock until owner sign-in UI, reconciliation, and multi-device tests are complete.
- Preview deployment must use the isolated `motorboy-db-preview` binding. Never point Preview at Production D1.
- No Production migration, secret, deployment, or merge is performed by this change.
