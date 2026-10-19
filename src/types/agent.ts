export type AgentType = 'stock_monitor' | 'job_monitor' | 'auto_repair' | 'smart_invoice';

export type AgentStatus = 'stopped' | 'running' | 'error' | 'paused';

export interface AgentConfig {
  id: AgentType;
  name: string;
  description: string;
  enabled: boolean;
  intervalMs: number; // how often to run
  lastRun?: string;
  nextRun?: string;
}

export interface AgentResult {
  agentId: AgentType;
  timestamp: string;
  status: 'ok' | 'warning' | 'error';
  message: string;
  details?: any[];
  actions?: AgentAction[];
}

export interface AgentAction {
  type: 'notify' | 'create_order' | 'update_job' | 'update_invoice' | 'log';
  title: string;
  description: string;
  data?: any;
  executed: boolean;
}

export interface AgentState {
  id: AgentType;
  status: AgentStatus;
  lastRun?: string;
  lastResult?: AgentResult;
  errorCount: number;
  totalRuns: number;
}

// Stock Monitor specific
export interface StockAlert {
  partName: string;
  currentStock: number;
  minThreshold: number;
  suggestedOrder: number;
  urgency: 'low' | 'medium' | 'high' | 'critical';
  affiliateUrl?: string;
}

// Job Monitor specific
export interface JobAlert {
  jobId: string;
  customerName: string;
  bikeModel: string;
  status: string;
  daysInShop: number;
  alertType: 'stuck' | 'waiting_parts' | 'needs_delivery' | 'overdue';
  message: string;
}

// Smart Invoice specific
export interface InvoiceAlert {
  billNo: string;
  customerName: string;
  alertType: 'missing_parts' | 'price_mismatch' | 'incomplete' | 'duplicate';
  message: string;
  suggestedFix?: string;
}
