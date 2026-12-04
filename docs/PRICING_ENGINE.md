# MotorBoy Pricing & Costing Foundation

## Purpose
A shared, versioned pricing engine for parts, labor, repair services, packages, and invoices. It is independent of UI and can later be called by the web app, server-side AI tools, and other MotorBoy modules.

## Money and rounding
- Persist monetary values as integer satang (THB × 100).
- Percentages use basis points (10,000 = 100%).
- Parse decimal money from strings; do not use binary floating point to decide invoice totals.
- Round cost allocations and minimum prices upward so fractional satang never silently reduces cost recovery.
- Save the engine version and input/output snapshot for every approved calculation.

## Price model
1. Direct part cost = verified supplier invoice cost + inbound shipping + non-creditable fees.
2. Loaded labor cost = actual compensation plus applicable employer costs/benefits, allocated by productive billable minutes (not all clock hours).
3. Operating overhead = actual electricity, water, fuel, rent, communications, consumables, tool depreciation/maintenance, and other verified shop expenses, allocated by a declared basis.
4. Job cost = direct cost + allocated overhead + consumables + tool depreciation + travel.
5. Minimum net price = ceil(job cost / (1 - target gross margin)).
6. VAT is calculated as a separate tax component only when the shop's tax profile says it is registered. The output VAT is not profit. VAT-inclusive and VAT-exclusive prices are distinct modes.
7. Income tax is not added as if it were VAT. It belongs to business-level tax accounting; withholding tax is recorded as a tax credit/receivable where applicable.

## Data source hierarchy
- Official national/regional rules: source URL, publication date, effective date, jurisdiction, and confidence are mandatory.
- Shop bills and meter readings: use the shop's actual invoices and measured usage.
- Owner-entered assumptions: mark provisional and require review.
- Estimates: visibly provisional and never presented as verified costs.
- A national reference (minimum wage, tariff, fuel price, tax rule) is not silently substituted for the shop's actual bill or legal profile.

## Safety gates
- Missing purchase cost is NULL/unknown, never 70% of selling price.
- A price cannot be marked verified if cost inputs are unknown, expired, or estimated without explicit approval.
- Block negative amounts, margin >= 100%, duplicate tax application, and cost allocation with zero productive minutes.
- Alert when selling price is below known cost + allocated overhead.
- Keep effective-dated policy versions; historical invoices retain the version and snapshot used at the time.
- No production migration, no UI changes, no inventory import, and no changes to existing offline data in this foundation PR.

## Thailand reference parameters to maintain
- Minimum wage: by province/district and effective date; national legal table is a reference, not an assumed wage paid by the shop.
- VAT: registration status is shop-specific; do not automatically add 7% to every business or every old invoice.
- Electricity: retain tariff category, meter type, billing period, base charge, Ft, VAT and bill total; actual shop bill is the cost source.
- Water: tariff and service charges by provider/area and billing period; actual bill is preferred.
- Fuel: fuel type, provider/area, price date, and actual consumption or measured distance/efficiency.
- Social security/employer contributions and other payroll costs: effective-dated official rates plus actual payroll profile.
- Income tax, withholding tax and VAT are separate accounting concepts.

## Next integration stages
1. Add protected server APIs for policy and cost profiles after authentication/authorization is agreed.
2. Reconcile local inventory without inventing costs; migrate known costs only with source evidence.
3. Connect invoice/repair calculators to this engine behind regression tests.
4. Add settings UI only after the backend schema and calculation contract are reviewed.
