# OBD-II ECU scanner

## Scope and limits

The scanner is an opt-in BLE ELM327-style tool for **generic OBD-II DTCs only**. It probes Mode 01 PID 00, then reads stored (Mode 03), pending (Mode 07), and permanent (Mode 0A) codes. The app does not currently read Mode 02 freeze-frame, live data, manufacturer-specific motorcycle fault codes, ABS, or other proprietary ECU modules. A code describes a reported circuit/condition; it is not proof that a named part has failed.

BLE serial profiles currently recognized are Nordic UART (NUS), FFE0/FFE1, FFF0/FFF1/FFF2, plus a discovered UART service that exposes both write and notify/indicate characteristics. This is not Bluetooth Classic support and is not a claim that every BLE adapter, ELM clone, vehicle, or motorcycle ECU works. The adapter make/model and target vehicle have not yet been validated on hardware.

## Workshop workflow

This screen is a **shop-floor tool for technicians**, not a customer self-service page. The workflow follows a repair order so the scan, repair note, and clear attempt can be traced to the right motorcycle and staff member.

1. Start from the active repair order when available. Confirm the customer, exact motorcycle model, plate (or customer name), odometer, reported symptoms, and technician name. Walk-in jobs can be entered directly. A real scan is blocked until the model, a vehicle/order identifier, and the technician are recorded.
2. Connect the BLE ELM327-style adapter, then scan **before repair**. A completed scan is saved to this device's IndexedDB with the order ID, vehicle, odometer, technician, adapter, and intake note. An unsupported ECU response is an error, not “no codes.”
3. Review the stored, pending, and permanent DTC groups. Treat codes as inspection leads, not proof that a named part failed. The estimate uses only the shop's inspection-labor catalog; parts and repair prices remain unknown until a technician inspects the vehicle.
4. Complete the repair, then enter the work performed in the clear-code confirmation. Mode 04 is available only for a saved report containing DTCs that matches the active order/vehicle, with a live adapter connection and a technician recorded. The technician must also type **ลบโค้ดแล้ว** and acknowledge the clear warning.
5. After the clear attempt, the adapter re-reads DTCs where supported. The result is stored against the original pre-repair report. The screen reports ECU acknowledgement and the post-clear read separately; an acknowledgement alone does not certify that the repair is complete.
6. **แนบผลสแกนเข้าประวัติซ่อม** is a deliberate action. It copies a shop summary—including order/vehicle details and recorded repair reason—to the normal repair-history queue, which follows the shop's existing sync settings. The raw OBD report remains local unless the technician attaches that summary.

## Clearing codes

The shared clear guard rejects reports with no DTCs, a prior clear attempt, a historical report, or a report that does not match the current work context. A clear-attempt marker is saved before sending Mode 04, so the same report cannot trigger a second clear if the app closes before the ECU response is stored; a fresh scan is required. The confirmation explains that clearing may erase freeze-frame/readiness information and does not repair the cause. ECU response and any available post-clear DTC read are saved locally when the final write succeeds.

Permanent codes may remain, an adapter may time out, and the ECU/vehicle may reject standard Mode 04. Only trained shop staff should use the write action, after the recorded repair and with the motorcycle secured in the work bay.

## Platform permissions and data

- Web: requires a browser that implements Web Bluetooth and user-initiated device selection.
- Capacitor Android: uses the BLE plugin; requests scan/connect permissions only on the connect flow and asserts `neverForLocation`. Android 12 (API 31)+ is supported for scanning without location permission. Older Android is intentionally rejected rather than requesting location.
- Existing Android WebView shell: uses the app's native BLE bridge, which applies the same API 31+ restriction and trusted-page check.
- Scan reports are local-only in Dexie `obdScans`; they are deliberately excluded from cloud sync. A technician can explicitly attach a short report to the regular repair history.

## Verification

`npm run test:obd2` covers DTC parsing, BLE UART profile selection, local report create/read/delete, the persisted clear-attempt reload guard, Mode 04 confirmation/pre-scan-save checks, canceled connection cleanup, conservative labor hints, and exact vehicle-history matching. `npm run android:check` and `npm run android:capacitor:check` statically validate the two separate Android shells. Real adapter, Android BLE runtime, and target ECU tests are still required before treating any particular vehicle/adapter pair as supported.
