export type ObdDtcState = 'stored' | 'pending' | 'permanent';
export type ObdDtcSystem = 'powertrain' | 'body' | 'chassis' | 'network';
export type ObdSeverity = 'info' | 'warning' | 'urgent';
export type ObdReadStatus = 'ok' | 'no_data' | 'unsupported' | 'error';

/** A decoded generic OBD-II DTC. Manufacturer-specific definitions are never guessed. */
export interface ObdDtcRecord {
  code: string;
  state: ObdDtcState;
  system: ObdDtcSystem;
  severity: ObdSeverity;
  title: string;
  description: string;
  nextChecks: string[];
  /** True when the code has a known generic SAE description in this app. */
  genericDefinition: boolean;
}

export interface ObdDtcReadResult {
  status: ObdReadStatus;
  codes: ObdDtcRecord[];
  message?: string;
}

export interface ObdDtcSnapshot {
  stored: ObdDtcReadResult;
  pending: ObdDtcReadResult;
  permanent: ObdDtcReadResult;
}

export interface ObdVehicleIdentity {
  customerId?: string;
  customerName?: string;
  phone?: string;
  licensePlate?: string;
  bikeModel?: string;
}

export interface ObdClearResult {
  attemptedAt: string;
  success: boolean;
  message: string;
  /** Technician-entered repair work required before sending a clear command. Stored on this device only. */
  reason?: string;
  /** Codes re-read after the clear attempt; permanent DTCs may remain by design. */
  after?: ObdDtcSnapshot;
}

/** Stored locally on this device only; OBD reports are deliberately not added to cloud sync payloads. */
export interface ObdScanRecord extends ObdVehicleIdentity {
  id: string;
  createdAt: string;
  /** Local repair-order context for workshop traceability; not part of cloud sync unless explicitly attached. */
  jobId?: string;
  mileage?: string;
  technicianName?: string;
  adapterName?: string;
  protocol?: string;
  snapshot: ObdDtcSnapshot;
  clearResult?: ObdClearResult;
  note?: string;
}

export interface ObdPriceHint {
  laborName: string;
  price: number;
  source: 'labor_catalog';
  note: string;
}

export interface ObdAssessment {
  codes: ObdDtcRecord[];
  repeatedCodes: string[];
  summary: string;
  laborHints: ObdPriceHint[];
  partsEstimate: null;
  safetyNote: string;
}
