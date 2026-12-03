# MotorBoy Ecosystem Boundary — Shop Workplace

Status: Phase 1 blueprint. This document defines the target architecture; it does not claim that the listed services or migrations are deployed.

## Mission

MotorBoy Shop is the technician's workplace: inventory, purchasing, stock movements, customers, repair jobs, appointments, invoices and the Shop-facing UI. It is not the authoritative home for long-term mechanic knowledge or AI media analysis.

## Target topology

```text
Browser / Android WebView (UI only; volatile in-memory state)
  |
  | HTTPS + authenticated owner/staff session
  v
Cloudflare Pages + Pages Functions (Shop API / BFF)
  |-- D1: authoritative Shop relational data
  |-- R2: product and document media
  |-- Durable Objects: per-shop realtime fan-out / WebSocket coordination
  |-- Queues: optional asynchronous image processing and integration delivery
  |
  | authenticated service-to-service request (short-lived/scoped)
  v
RCMB AI API (MotorBoy-Studio; separate service, DB and media store)
```

## Ownership boundary

### Shop D1 owns
- Product catalog: SKU, part number, brand, compatible vehicle/model, unit, cost, selling price, active state.
- Inventory balances and append-only stock movements: receiving, sale, adjustment, return, transfer and correction.
- Suppliers and purchase receipts.
- Customers, repair jobs, appointments, invoices, payment records and shop operational history.
- References to product images/documents stored in R2 (object key, content type, size, checksum, dimensions, timestamps).

D1 is the source of truth. Do not keep a second authoritative inventory/customer/bill database in the browser, Dexie, IndexedDB, localStorage or an offline queue.

### Shop R2 owns
- Product/spare-part images, fiche snapshots owned by the Shop, and Shop operational attachments.
- D1 stores metadata and opaque object keys, never base64 image blobs.
- Use private objects by default; issue short-lived signed access/upload URLs after authorization. Validate size, MIME type, checksum and ownership on completion.

### Shop does not own
- Long-term repair knowledge corpus, diagnostic reasoning history intended for AI retrieval, model evaluations, embeddings, private audio/video analysis archives or sandbox execution state. Those belong to RCMB AI.
- Do not mirror RCMB AI knowledge tables into Shop D1. Shop may keep a minimal analysis reference and user-visible result summary needed for the job.

## Realtime and consistency

- Every mutation is validated and committed server-side before the UI shows it as saved.
- Use D1 as canonical state; use integer `version` / `updated_at` and conditional updates for optimistic concurrency.
- Record stock changes in an append-only `inventory_movements` ledger. Update the current balance in the same D1 transaction/batch; never calculate authoritative stock from client state.
- After a successful commit, publish a small event through a Durable Object: `tenant_id`, `entity_type`, `entity_id`, `version`, `event_type`, `occurred_at`. Do not broadcast customer details, invoice payloads or media.
- Other devices receive the event and refetch the canonical entity/list from the API. On reconnect, refetch the current screen's required data. Events are hints, not the source of truth.
- Handle duplicate delivery and stale events by comparing versions. No last-write-wins merge for money or stock.

## Authentication and service boundaries

- The current no-login design is not acceptable for real customer, invoice and multi-device data. Add owner/staff authentication before production data migration.
- Prefer Cloudflare Access / authenticated identity with server-validated JWT and role checks for the current owner-operated deployment. Keep the identity layer replaceable for future staff accounts.
- The Android WebView is a UI shell only; it receives no database credentials, AI provider keys, service tokens or privileged API keys.
- Browser and WebView call only Shop Pages Functions. Pages Functions call RCMB AI server-to-server using a distinct secret and least-privilege scope.
- Separate human review credentials from runtime credentials. Never expose review keys to Shop.
- Apply rate limits, request size limits, schema validation, audit records and `Cache-Control: no-store` to private API responses.

## No client-side business persistence

- Remove business/analysis writes to localStorage, IndexedDB/Dexie, Cache API, browser databases and Offline Queue.
- Remove client-provided Gemini keys and all AI keys from browser/WebView settings. AI provider secrets live only in server secret bindings.
- Keep only transient UI state in memory. Static application assets may be cached, but never private API responses, customer data, invoices, inventory data, analysis media or signed private object responses.
- When offline, show an explicit unavailable state. Do not queue writes, pretend a write succeeded, or display stale data as current.
- Upload selection/capture necessarily uses temporary browser/OS memory buffers; the app must not intentionally persist the business file after upload.

## Suggested D1 domain tables

`users/roles` (or external identity mapping), `products`, `product_media`, `suppliers`, `purchase_receipts`, `purchase_receipt_lines`, `inventory_balances`, `inventory_movements`, `customers`, `repair_jobs`, `repair_job_lines`, `appointments`, `invoices`, `invoice_lines`, `payments`, `integration_requests`, `audit_events`.

Use explicit foreign keys, unique SKU constraints, integer minor units for money (THB satang), ISO timestamps, soft-delete only where legally/operationally justified, and tenant/store identifiers from the start. Do not store all operational entities as opaque JSON blobs.

## Shop → RCMB AI contract

Shop sends only the minimum required context: a generated `case_id`, vehicle identity, symptoms, technician observations, relevant diagnostic readings and media object references/upload grants. Customer name, phone, address, invoice/payment data and stock balances are excluded unless explicitly needed and approved.

The Shop stores the RCMB AI `analysis_id`, status and concise result reference against a repair job. RCMB AI remains authoritative for full analysis and knowledge records. Sharing a case into reusable knowledge is a separate explicit technician approval action.

## Migration sequence (no production data movement in Phase 1)

1. Inventory all current Dexie/localStorage/IndexedDB writes and identify the source of truth for each feature.
2. Design versioned D1 migrations and API contracts; create a staging D1 database first.
3. Implement server CRUD and tests for one vertical slice (products + inventory movements) before moving customers or invoices.
4. Implement server-backed image upload to R2 and metadata lifecycle.
5. Add auth and multi-device realtime; test conflict, duplicate event, reconnect and offline failure behavior.
6. Migrate data only after export, validation, backup and explicit cutover approval. Keep rollback plan.
7. Remove old local persistence and offline sync code only after all callers are migrated and regression tests pass.

## Explicit non-goals

- No shared database between Shop and RCMB AI.
- No client-side database as a fallback.
- No silent offline writes.
- No direct browser-to-RCMB-AI privileged calls.
- No automatic ingestion of every repair upload into the knowledge corpus.
- No production migration, secret changes, or deployment as part of this blueprint.
