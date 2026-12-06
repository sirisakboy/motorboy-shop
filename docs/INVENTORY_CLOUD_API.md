# Inventory Cloud API

This API is the first server-side step toward one shared stock ledger across shop devices.

## Authentication (fail closed)

Configure these Cloudflare Pages secrets before enabling the client integration:

- `SHOP_INVENTORY_PIN`: owner PIN, at least 8 characters.
- `SHOP_INVENTORY_SESSION_SECRET`: random secret, at least 32 characters.

The PIN is sent only to `POST /api/inventory/login`. A successful login issues a 12-hour HttpOnly, Secure, SameSite=Lax cookie scoped to `/api/inventory`. Login attempts are rate-limited atomically in D1 and fail closed if the limiter cannot be enforced. The PIN and session signing secret must never be included in Vite variables, browser code, APK assets, or Git.

Without both secrets, login and inventory routes fail closed. No production secret is configured by this change.

## Routes

- `POST /api/inventory/login` — owner PIN login.
- `DELETE /api/inventory/login` — clear the session cookie.
- `GET /api/inventory?limit=100&cursor=<updatedAt>` — authenticated inventory read.
- `POST /api/inventory/items` — authenticated create/update with optimistic `expectedVersion`.
- `DELETE /api/inventory/items/:id` — authenticated soft-deactivation with `expectedVersion` and a durable idempotency key.

POST body uses THB values in the same whole-baht unit currently used by the inventory UI. A known purchase cost is required before positive stock receipt. A non-null cost must include `costSource` (`purchase_invoice`, `supplier_receipt`, or `owner_confirmed`) and a non-empty `costReference`. Changing a verified cost requires new source and reference evidence. An existing verified cost cannot be cleared by a normal edit. Selling price must be greater than or equal to known cost. Unknown costs remain NULL; no derived 70% cost is accepted.

A stock delta requires a stable `idempotencyKey` reused across retries. The item update records a unique `last_operation_id`; movement and audit inserts are conditional on that exact operation having updated the item row. This closes the stale-version race where another request could otherwise satisfy a version-only guard. Item, movement, and audit statements are sent in one D1 batch. Clients must handle HTTP 409 by reloading the latest item.

## Explicit Outbox transport (not wired to UI)

The client now has single-operation transport helpers, `pushInventoryUpsert` and `pushInventoryDeactivation`, for durable outbox records that have already been explicitly moved to `sending`. They are invoked only by explicit confirmed UI actions, never by startup recovery or polling.

The upsert payload must contain the item fields expected by `POST /api/inventory/items`: `name`, `sellPrice`, optional `partNo`, `category`, `minThreshold`, `location`, `supplier`, `costPrice`, `costSource`, `costReference`, and integer `stockDelta` (omitted means zero). For a stock receipt, include positive `stockDelta` plus verified cost provenance. The transport supplies the outbox `entityId`, stable `idempotencyKey`, and `expectedVersion`; local image data is rejected. The API response is validated before it is returned to the caller.

HTTP 409, including a duplicate movement key, is a manual-review outcome. The client must refresh and reconcile; it must not silently mark the operation complete or generate a new idempotency key.

Local-only items with exactly zero stock can be explicitly published as metadata-only records. The action sends `stockDelta: 0`; it never imports a positive local stock balance or assumes a purchase cost. Items with nonzero stock require a separate reconciliation and verified-cost workflow.

## Retry-safe soft deactivation

The DELETE route requires `expectedVersion` and a stable `idempotencyKey` (or the same value in `X-Request-ID`) on every retry. Migration `0008_inventory_idempotency.sql` adds a durable key table containing the request hash, item identity, operation type and original response. A unique key claim token guards the item update; the audit row and stored response are committed in the same D1 batch. Repeating the same key with the same item and expected version returns the original success with `replayed: true`. Reusing the key for a different item or payload returns HTTP 409. Version races return 409 and release the unused key claim. Physical deletion remains forbidden.

The client transport helper `pushInventoryDeactivation` sends one confirmed `sending` outbox record using DELETE, forwards the stable key in both body and `X-Request-ID`, and validates the exact resulting version. A failed ambiguous request remains in the outbox with the same key so a user-confirmed retry can replay the original result. The UI action is separate from local deletion and never removes the LocalStorage item.

## Rollout gates

- This PR adds protected APIs only. It does not yet switch `useInventory` from localStorage to D1.
- Cloud refresh stores a separate read-only snapshot; it never replaces or merges LocalStorage records. Conflicts and imports require a later explicit reconciliation flow.
- Existing localStorage and Dexie records are preserved and are not auto-imported.
- Do not enable client writes or import legacy stock until owner sign-in UI, reconciliation, and multi-device tests are complete.
- Preview deployment must use the isolated `motorboy-db-preview` binding. Never point Preview at Production D1.
- No Production migration, secret, deployment, or merge is performed by this change.
