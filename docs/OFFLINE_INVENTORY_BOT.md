# Offline inventory assistant

The stock assistant runs locally and does not need an internet connection. `Local-0.1` is still a deterministic, rule-based offline engine, not an open-ended local language model. It can parse supported shop commands and calculate explainable inventory metrics from the data available on this device.

## Use it

Open **Inventory** and use **Offline inventory bot** to:

- Run a review immediately.
- Optionally enable recurring reviews while the app is open (every 6, 12, or 24 hours).
- Choose a 7-, 30-, or 90-day invoice window and a 7-, 14-, or 30-day stock-coverage target.
- Review low-stock items and suggested quantities. The bot never changes stock or creates a purchase order automatically.

Recurring checks run when the app opens and while it remains open. They do not run as an operating-system background task after the app is closed.

The offline chat also accepts questions such as:

- `อะไหล่ไหนใกล้หมดบ้าง`
- `สต็อกอะไรควรสั่งเพิ่ม`
- `หมวดไหนขายดี`

To create a review action card, try `วิเคราะห์สต็อกและวางแผนสั่งซื้อ` or `เช็คของใกล้หมด`. **Demand forecasts and review recommendations are advisory only**; they never mutate stock or create purchase orders.

## Confirmed inventory edits from chat

The online assistant can propose one action containing up to 20 inventory operations. The offline command parser supports explicit stock batches and simple category/price edits, for example:

- `เพิ่มสต็อก น้ำมันเครื่อง 4T 0.8L 3 ขวด และ ผ้าเบรก Wave 110i -2 ชิ้น`
- `เปลี่ยนหมวดหมู่ของ ยางในจักรยาน เป็น จักรยาน · ยางใน; ตั้งราคาขายของ ผ้าเบรก Wave 110i เป็น 95 บาท`
- `ตั้งราคาพร้อมบริการของ ผ้าเบรก Wave 110i เป็น 140 บาท`

Every edit stays pending until the owner confirms its action card. The card shows the matched item/Part No., current-to-proposed stock, category, selling price, and combined service price. Use a Part No. or full name if a short name matches multiple items; ambiguous matches are skipped. A missing item requested with **add stock** is visibly marked as a new item in the preview and is created only after confirmation; deductions and metadata-only edits never create missing items. Explicit prices/categories are applied only when requested. Standard prices come only from the shop's local price list when the user explicitly asks for that list; market prices and purchase cost are never invented or changed by the inventory action. The service price is the combined selling total with installation/service included.

After a confirmed edit, the app verifies and uses an owner PIN already held in the current tab to sync the inventory. If no PIN is available, it opens the Cloud Sync PIN card; connecting there syncs the updated inventory. Updates remain saved locally if the device is offline or Cloud Sync is unavailable; retry manually from Cloud Sync, or the app retries on reconnection when a PIN is already saved. Customers, pending bills, and part photos remain device-local under the existing sync boundary.

## What the numbers mean

Demand is calculated only from actual `deductedParts` recorded on local, non-cancelled invoices and matched to the current inventory by item ID, part number, or an unambiguous name. Current and locally archived invoice records are considered. Invoice customer details are not included in the analysis context sent to offline chat.

For an item with recorded deductions:

- Average daily demand = units deducted in the selected window ÷ window days.
- Target stock = the greater of the item's minimum threshold or average daily demand × target coverage days, rounded up.
- Suggested quantity = target stock − current stock, floored at zero.
- Days of cover = current stock ÷ average daily demand.

Low stock is also surfaced from the item's configured minimum threshold, even when there is no sales evidence. If there are no matched invoice deductions, the assistant says the demand estimate is unavailable rather than treating missing history as zero demand.

## Archive and privacy

Weekly hygiene moves synced records older than seven days into the local IndexedDB archive. Archived rows have no automatic expiry in this feature, so they remain on this device under the existing archive policy. Demand analysis is still cut off by the invoice date (`createdAt`, falling back to `updatedAt`) and the selected 7-, 30-, or 90-day window; `archivedAt` does not make an old invoice count as a recent sale.

Raw invoice-history rows—including their `customerName`, `details`, and `deductedParts` fields—and the invoice-derived inventory context are not serialized into `/api/chat`; that context is passed only to browser-side Local-0.1. Cloud Sync keeps pending invoices and customer records device-local, and weekly shared-knowledge extraction skips invoice rows. Ordinary chat text and the app's separate, limited online `storeContext` are outside this invoice-history boundary.

## Limits

This is transparent arithmetic, not machine-learning demand forecasting. It does not know supplier lead time, minimum order quantities, seasonal changes, lost sales while out of stock, purchases outside recorded invoices, stock at other branches, or invoices that do not retain actual deductions. Recommendations are a review aid; verify supplier pack sizes and shop needs before ordering. The analysis uses local invoice history and is not a guarantee that all devices or stores have the same sales data.
