# Shared Inventory Cloud Sync

The app uses the local-first Cloud Sync architecture. The active shared inventory table is `cloud_inventory_items`; the app does **not** use the separate authoritative `inventory_items` API or a durable D1 inventory outbox.

## Endpoints and authorization

- `GET /api/cloud-sync/pull` — pull shared data and, when requested, the shared inventory snapshot/tombstones.
- `POST /api/cloud-sync/push` — push changed shared data and per-item inventory records/tombstones.
- Both endpoints require the shop-owner PIN in the `x-shop-inventory-pin` request header. The server-side expected PIN is the `SHOP_INVENTORY_PIN` Pages secret. Missing configuration fails closed; the PIN is never compiled into the browser or APK.
- The browser keeps the PIN in the current tab's `sessionStorage`, not localStorage. The shop owner can verify, clear, or re-enter it from **Offline Sync → System Status**.

## Inventory behavior

- The shop's inventory remains usable locally and offline. A user-initiated sync merges items per ID using last-write-wins timestamps; a delete tombstone prevents a stale offline device from resurrecting a removed item.
- Shared fields include stock, threshold, regular selling price, optional service-inclusive price, verified-cost metadata, fitment labels, and supplier/location details. Part images remain on the device that captured them.
- Customers, invoices, and pending repair bills are not sent as part of inventory sync.
- The inventory page's sync action runs the local-first Cloud Sync flow; it does not enqueue per-record D1 writes or expose an inventory outbox.

## Legacy D1 inventory schema

`0003_inventory_d1.sql` and `0007`–`0012` retain their migration names for installations that may already have applied those main-branch migrations. They are no-ops on fresh D1 databases. Previously created legacy tables are intentionally left untouched by this integration; no active endpoint or client path reads or writes them, and existing shop data is not dropped. The active shared inventory schema is created by `0013_cloud_inventory_sync.sql`. Dexie v7 also keeps the former local outbox table registered solely so existing browser databases are not silently upgraded by deleting that data; the app has no outbox sender, API, or UI.

## Deploy notes

Set `SHOP_INVENTORY_PIN` as a Cloudflare Pages secret before enabling shared inventory sync. See [Cloudflare deployment](DEPLOY_CLOUDFLARE.md#pin-เจ้าของร้านสำหรับเชื่อมต่อข้อมูลกลาง-cloud-sync) for setup and verification steps. No inventory-specific migration or dashboard edit is part of local development or CI validation.
