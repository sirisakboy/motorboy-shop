# OBD-II ECU scanner

## Scope and limits

The scanner is an opt-in BLE ELM327-style tool for **generic OBD-II DTCs only**. It probes Mode 01 PID 00, then reads stored (Mode 03), pending (Mode 07), and permanent (Mode 0A) codes. The app does not currently read Mode 02 freeze-frame, live data, manufacturer-specific motorcycle fault codes, ABS, or other proprietary ECU modules. A code describes a reported circuit/condition; it is not proof that a named part has failed.

BLE serial profiles currently recognized are Nordic UART (NUS), FFE0/FFE1, FFF0/FFF1/FFF2, plus a discovered UART service that exposes both write and notify/indicate characteristics. This is not Bluetooth Classic support and is not a claim that every BLE adapter, ELM clone, vehicle, or motorcycle ECU works. The adapter make/model and target vehicle have not yet been validated on hardware.

## User flow

1. Enter/check the customer, exact bike model, and preferably the license plate. The active repair job is prefilled when available.
2. Tap **ค้นหา / เชื่อมต่อ**, select the BLE adapter, and wait for the ELM handshake.
3. Tap **สแกน DTC**. A successful report is saved to this device's IndexedDB before it is shown as a completed report. An unsupported ECU response is an error, not “no codes.”
4. Review each DTC's generic description and inspection suggestions. The estimate uses only the shop's engine/electrical inspection-labor catalog; parts and repair prices remain unknown until a technician inspects the vehicle.
5. Repair-history lookup checks the current repair queue and locally archived repair notes/invoices. It uses an exact normalized license plate; without a plate it requires the exact customer name and bike model. Older DTCs are compared only against scans matched to that vehicle.
6. **แนบเข้าประวัติซ่อม** is a separate manual action. It copies a text summary into the normal repair-history queue, which follows the shop's existing sync settings. The raw local OBD scan itself is not synced automatically.

## Clearing codes

The UI does not expose Mode 04 until a saved report contains at least one DTC. Before sending Mode 04, it reloads that report from the local database and requires an explicit confirmation checkbox. A shared eligibility guard rejects reports with no DTCs or any saved clear-attempt result, including when an older report is opened after the modal is reopened. It saves a clear-attempt marker before sending, so the same report cannot trigger a second clear even if the app closes before the ECU response is stored; a fresh scan is required. The confirmation warns that clearing can erase freeze-frame/readiness information and does not repair the cause. ECU response and any available post-clear DTC read are stored with the pre-clear report when the final local write succeeds.

An ECU acknowledgement is not a repair verification. Permanent codes may remain, an adapter may time out, and the ECU/vehicle may reject standard Mode 04. Use the vehicle-specific service manual and safe workshop procedures.

## Platform permissions and data

- Web: requires a browser that implements Web Bluetooth and user-initiated device selection.
- Capacitor Android: uses the BLE plugin; requests scan/connect permissions only on the connect flow and asserts `neverForLocation`. Android 12 (API 31)+ is supported for scanning without location permission. Older Android is intentionally rejected rather than requesting location.
- Existing Android WebView shell: uses the app's native BLE bridge, which applies the same API 31+ restriction and trusted-page check.
- Scan reports are local-only in Dexie `obdScans`; they are deliberately excluded from cloud sync. A technician can explicitly attach a short report to the regular repair history.

## Verification

`npm run test:obd2` covers DTC parsing, BLE UART profile selection, local report create/read/delete, the persisted clear-attempt reload guard, Mode 04 confirmation/pre-scan-save checks, canceled connection cleanup, conservative labor hints, and exact vehicle-history matching. `npm run android:check` and `npm run android:capacitor:check` statically validate the two separate Android shells. Real adapter, Android BLE runtime, and target ECU tests are still required before treating any particular vehicle/adapter pair as supported.
