# MotorBoy Shop — Full-System Audit & Integration Plan

Audit baseline: `main` at `86bcf16f4baec44247daaa56bd85466d09c173da` (includes merged PR #51).
Work branch: `audit/full-system-mobile-ux`.
Scope: feature wiring, data integrity, voice workflows, mobile UI/UX, database/sync, OEM fiche, invoicing, and regression coverage.

## Existing feature inventory (reuse; do not duplicate)

| Domain | Existing implementation | Audit focus |
|---|---|---|
| Shop dictionary | `src/data/shopDictionary.ts`, `src/lib/shopSpeak.ts`, `src/lib/shopBinary.ts`, `ShopDictionaryPanel.tsx` | append-only binary IDs, slang resolution, engine compatibility, AI prompt wiring |
| Engine sound | `EngineSoundAnalyzerModal.tsx`, `mediaExtractor.ts`, `functions/api/chat.ts` | audio capture lifecycle, MIME/size constraints, model capability, transcript/evidence provenance, safe diagnostic uncertainty |
| Hands-free / voice notes | `HandsFreeDashboardModal.tsx`, `voiceNoteService.ts`, `speechService.ts`, `voiceTranslationBridge.ts` | shared microphone ownership, stop phrase, stream cleanup, note-to-job/customer linkage |
| Realtime call | `VoiceCallModal.tsx`, `voiceEngine.ts`, `aiService.ts` | actual transport status, WebRTC lifecycle, interruption, session expiry, tool/action approval |
| OEM parts diagrams | `PartsVisualLibrary.tsx`, `partsKnowledge.ts`, `functions/api/parts/fiche/*` | model/variant/page/part-number correctness, source attribution, offline cache, selected part → invoice |
| Parts market | `biggoService.ts`, `PartOfferPicker.tsx`, `functions/api/parts/biggo/*` | exact offer grouping, price freshness, merchant links, avoid fabricated availability/prices |
| Customers | `CustomerDatabase.tsx`, `useCustomers.ts` | duplicate matching, identity linkage, privacy and delete/restore behavior |
| Inventory | `useInventory.ts`, `InventoryTrackerModal.tsx`, `invoiceMath.ts` | stable item IDs, partNo matching, stock underflow, atomic stock changes |
| Invoice | `QuickInvoiceModal.tsx`, `CustomerInvoiceSlip.tsx`, `invoiceMath.ts`, `autoBillService.ts` | totals, discount/deposit/balance, own-parts mode, payment QR, stock rollback, duplicate invoice submission |
| Local database | `db.ts` (Dexie), LocalStorage hooks | migration integrity, quota, backup/restore, unavailable IndexedDB path |
| Cloud sync | `syncManager.ts`, Pages Functions, D1 | store isolation, auth/pairing, idempotency, revision/conflict resolution, snapshot recovery |

## Confirmed findings from source inspection

1. Voice confirmation used substring checks; a phrase such as `ไม่ตกลง` could match the affirmative token `ตกลง`. Added a fail-closed confirmation helper and regression cases on this branch.
2. Voice call reported `connected` after only a successful `/api/health` response. This is not proof of a live audio session. Realtime integration must set connected only after the WebRTC peer and session are established.
3. Mobile bottom navigation is `z-[60]`, while the call modal was `z-50`; call UI could be obscured. Raised the call dialog layer and added dialog semantics on this branch.
4. Cloud sync D1 schema stores shared state under a fixed `main` key. The client explicitly documents no login/token and syncs customers, inventory and jobs. Multi-shop use therefore needs a shop-pairing identity boundary before it is safe to enable across separate shops.
5. Dexie has schema migrations through v6; customer and inventory primary data currently also use LocalStorage hooks. Audit the dual persistence model before migrating any data.
6. The shop dictionary documents append-only 12-bit IDs. Never renumber, delete, or reorder existing identifiers; additions must be appended and compatibility-tested.
7. OEM fiche and market selection live in a very large modal component. Preserve source/part identity when routing a selected OEM part or offer into invoice line items.
8. Invoice calculations are centralized in `invoiceMath.ts`; all UI and action paths should call the same pure calculation and stock-adjustment functions rather than duplicate arithmetic.
9. Current mobile UX test is primarily offline/static-render and source-contract based. Add browser-level tests for real viewport, keyboard, touch, focus, microphone, and modal stacking behavior.
10. The app includes an online/offline toggle in UI state. Verify it cannot misrepresent actual `navigator.onLine` or backend connectivity as production network health.

## Required integration graph

```text
UI / Voice / Camera / OEM Fiche
          |
          v
Validated Intent + Active Job Context
          |
          +---- Shop Dictionary Resolver (canonical terms / engine constraints)
          |
          +---- AI Diagnosis (evidence + confidence + follow-up questions)
          |
          v
Garage Action Engine (typed, schema-validated actions)
          |
          v
Explicit Technician Approval (no automatic financial/stock mutations)
          |
          +---- Customer / Repair History
          +---- OEM Part / Inventory Resolver
          +---- Invoice Math / Payment State
          +---- Stock Ledger / Purchase Order
          |
          v
Local Persistence (Dexie / migration-safe storage)
          |
          +---- Backup / Snapshot / Restore
          +---- Authenticated, shop-scoped Cloud Sync
```

## Verification matrix required before production

- Voice: no false-positive confirmations; cancel/deny phrases; repeated commands; mic permission denied; device busy; background/close; interrupted speech; network loss; reconnect; actual WebRTC connected state.
- Engine sound: recording start/stop/cancel; track release; supported MIME; empty/corrupt/oversize audio; model unavailable; no fabricated diagnosis; evidence and confidence surfaced; link result to active job.
- Shop dictionary: binary IDs remain stable; unknown terms explain; Thai/Isan aliases resolve; 2T/4T/AT forbidden-part rules; single/set semantics; no duplicate or ambiguous mapping.
- OEM fiche: exact model/variant/page/part number; source and cache freshness; empty/error states; tap part → invoice preserves OEM code and compatibility; offline behavior explicit.
- Customer: duplicate by stable ID/phone/plate; edit and delete confirmation; history and invoice link; privacy in backup/sync.
- Inventory: duplicate part number; stock zero/negative; concurrent edits; invoice deduction; edit/cancel/restore stock; unmatched parts never silently deducted.
- Invoice: quantity, unit price, discount bounds, deposit, credit, paid/partial/unpaid, own-parts, PromptPay QR, repeated save, export/print, stock transaction and rollback.
- Database/sync: migrations from every supported version; IndexedDB unavailable; storage quota; interrupted write; stale revision; conflict; retry/idempotency; backup restore; shop isolation.
- Mobile: 320/360/390/430px widths; safe-area; no horizontal overflow; bottom nav vs modal layers; 48px touch targets; one-hand reach; keyboard avoidance; focus/dialog semantics; reduced motion.
- Build/release: typecheck, every test script, Pages Functions bundle, Android shell checks, browser E2E, production smoke test.

## Verified fixes on `audit/full-system-mobile-ux`

- Cloud sync hash now recursively canonicalizes nested object keys, preserves array order, serializes dates consistently, and rejects circular/non-JSON payloads instead of returning a time-based pseudo-hash.
- Inventory resolution now fails closed when an explicit ID/part number is missing and when name-only matching is ambiguous; this prevents an OEM part from silently deducting a different local stock row.
- Voice dialog now locks background scroll, traps Tab focus, closes on Escape, restores focus, uses a full-height safe-area mobile layout, and enlarges primary touch targets.
- Voice connection labels now describe the actual browser Speech Recognition + AI chat path; they no longer claim “Turbo Live Voice”/Realtime WebRTC. The current call implementation is still not a WebRTC Realtime session.
- Added CI regression scripts for nested sync hashing and invoice stock identity, plus static mobile voice-dialog contracts. Static checks do not replace browser/device E2E.

## Current verification status

- Baseline CI on commit `d0510bd2368250dd3b47fc8b7f1b58c2d31c6d03`: passed.
- Follow-up CI on commit `0739159517340d7f80bcaa37824b1cba333642f0`: lint and existing suites passed through voice-safety; the new sync-hash test initially failed because two test cases incorrectly expected different inputs to hash equally. The test assertions were corrected in a later commit; a fresh CI run is still required to confirm the correction and all later changes.
- No browser/device E2E, live OpenAI Realtime session, D1 isolation, or production smoke test is claimed as complete.

## Change policy

- Do not modify `main` directly.
- No destructive schema or data migration without backup, forward migration, rollback plan, and migration tests.
- No deployment or secret mutation from this audit branch.
- Do not claim a feature is verified from source inspection alone; mark static review, unit-tested, browser-tested, and production-tested separately.
