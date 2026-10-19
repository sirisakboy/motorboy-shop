/**
 * MotorBoy Agent Worker Service
 * 
 * ระบบ Agent อัตโนมัติสำหรับร้านบอย อะไหล่ยนต์
 * - Stock Monitor: ตรวจสอบสินค้าใกล้หมด แนะนำสั่งซื้อ
 * - Job Monitor: ตรวจสอบงานซ่อมค้าง แจ้งเตือนส่งมอบ
 * - Auto Repair: วิเคราะห์อาการรถ แนะนำการซ่อม
 * - Smart Invoice: ตรวจสอบบิล คำนวณราคาอัตโนมัติ
 */

import type {
  AgentType,
  AgentConfig,
  AgentResult,
  AgentAction,
  AgentState,
  StockAlert,
  JobAlert,
  InvoiceAlert,
} from '../types/agent';
import type { InventoryItem, ActiveJob, PendingSyncItem } from '../types';

// ============================================================
// Agent Configurations
// ============================================================

const AGENT_CONFIGS: Record<AgentType, AgentConfig> = {
  stock_monitor: {
    id: 'stock_monitor',
    name: 'Stock Monitor',
    description: 'ตรวจสอบสินค้าใกล้หมด แนะนำสั่งซื้ออัตโนมัติ',
    enabled: true,
    intervalMs: 5 * 60 * 1000, // every 5 minutes
  },
  job_monitor: {
    id: 'job_monitor',
    name: 'Job Monitor',
    description: 'ตรวจสอบงานซ่อมค้าง ส่งมอบล่าช้า',
    enabled: true,
    intervalMs: 10 * 60 * 1000, // every 10 minutes
  },
  auto_repair: {
    id: 'auto_repair',
    name: 'Auto Repair',
    description: 'วิเคราะห์อาการรถ แนะนำการซ่อมเมื่อเปิดเคส',
    enabled: true,
    intervalMs: 0, // triggered on event, not interval
  },
  smart_invoice: {
    id: 'smart_invoice',
    name: 'Smart Invoice',
    description: 'ตรวจสอบบิล คำนวณราคา แจ้งเตือนเมื่อบิลผิดปกติ',
    enabled: true,
    intervalMs: 0, // triggered on event, not interval
  },
};

// ============================================================
// Agent State Management
// ============================================================

const agentStates: Record<AgentType, AgentState> = {
  stock_monitor: { id: 'stock_monitor', status: 'stopped', errorCount: 0, totalRuns: 0 },
  job_monitor: { id: 'job_monitor', status: 'stopped', errorCount: 0, totalRuns: 0 },
  auto_repair: { id: 'auto_repair', status: 'stopped', errorCount: 0, totalRuns: 0 },
  smart_invoice: { id: 'smart_invoice', status: 'stopped', errorCount: 0, totalRuns: 0 },
};

const agentTimers: Record<AgentType, NodeJS.Timeout | null> = {
  stock_monitor: null,
  job_monitor: null,
  auto_repair: null,
  smart_invoice: null,
};

// ============================================================
// Watched shop data — ซิงก์จาก frontend (localStorage ร้าน) ผ่าน /api/agents/watch
// interval agents (stock/job) รันบนข้อมูลนี้ ไม่ใช่ค่าว่างอีกต่อไป
// ============================================================

let watchedInventory: InventoryItem[] = [];
let watchedJobs: ActiveJob[] = [];

export function setWatchedInventory(items: InventoryItem[]): void {
  watchedInventory = Array.isArray(items) ? items : [];
}

export function setWatchedJobs(jobs: ActiveJob[]): void {
  watchedJobs = Array.isArray(jobs) ? jobs : [];
}

export function getWatchedCounts(): { inventory: number; jobs: number } {
  return { inventory: watchedInventory.length, jobs: watchedJobs.length };
}

// ============================================================
// Public API
// ============================================================

export function getAgentConfigs(): AgentConfig[] {
  return Object.values(AGENT_CONFIGS);
}

export function getAgentStates(): AgentState[] {
  return Object.values(agentStates);
}

export function getAgentState(id: AgentType): AgentState | null {
  return agentStates[id] || null;
}

export function getAgentConfig(id: AgentType): AgentConfig | null {
  return AGENT_CONFIGS[id] || null;
}

export function startAgent(id: AgentType): { ok: boolean; message: string } {
  const config = AGENT_CONFIGS[id];
  if (!config) return { ok: false, message: `Agent ${id} not found` };
  if (agentStates[id].status === 'running') return { ok: false, message: `Agent ${id} already running` };

  agentStates[id].status = 'running';
  agentStates[id].errorCount = 0;

  // Event-triggered agents don't need timers
  if (config.intervalMs > 0) {
    agentTimers[id] = setInterval(() => runAgent(id), config.intervalMs);
  }

  console.log(`[Agent] Started: ${config.name}`);
  return { ok: true, message: `Agent ${config.name} started` };
}

export function stopAgent(id: AgentType): { ok: boolean; message: string } {
  const config = AGENT_CONFIGS[id];
  if (!config) return { ok: false, message: `Agent ${id} not found` };
  if (agentStates[id].status !== 'running') return { ok: false, message: `Agent ${id} not running` };

  agentStates[id].status = 'stopped';

  if (agentTimers[id]) {
    clearInterval(agentTimers[id]);
    agentTimers[id] = null;
  }

  console.log(`[Agent] Stopped: ${config.name}`);
  return { ok: true, message: `Agent ${config.name} stopped` };
}

export function startAllAgents(): { ok: boolean; results: Array<{ id: AgentType; message: string }> } {
  const results: Array<{ id: AgentType; message: string }> = [];
  for (const id of Object.keys(AGENT_CONFIGS) as AgentType[]) {
    const res = startAgent(id);
    results.push({ id, message: res.message });
  }
  return { ok: true, results };
}

export function stopAllAgents(): { ok: boolean; results: Array<{ id: AgentType; message: string }> } {
  const results: Array<{ id: AgentType; message: string }> = [];
  for (const id of Object.keys(AGENT_CONFIGS) as AgentType[]) {
    const res = stopAgent(id);
    results.push({ id, message: res.message });
  }
  return { ok: true, results };
}

// ============================================================
// Agent Runners
// ============================================================

export async function runAgent(id: AgentType): Promise<AgentResult> {
  const config = AGENT_CONFIGS[id];
  const state = agentStates[id];

  state.lastRun = new Date().toISOString();
  config.lastRun = state.lastRun;
  config.nextRun = new Date(Date.now() + config.intervalMs).toISOString();

  try {
    let result: AgentResult;

    switch (id) {
      case 'stock_monitor':
        result = await runStockMonitor();
        break;
      case 'job_monitor':
        result = await runJobMonitor();
        break;
      case 'auto_repair':
        result = await runAutoRepair();
        break;
      case 'smart_invoice':
        result = await runSmartInvoice();
        break;
      default:
        result = createResult(id, 'error', `Unknown agent: ${id}`);
    }

    state.lastResult = result;
    state.totalRuns++;

    if (result.status === 'error') {
      state.errorCount++;
    }

    return result;
  } catch (err: any) {
    state.errorCount++;
    const result = createResult(id, 'error', err.message || 'Unknown error');
    state.lastResult = result;
    return result;
  }
}

// ============================================================
// Stock Monitor Agent
// ============================================================

async function runStockMonitor(): Promise<AgentResult> {
  if (watchedInventory.length === 0) {
    return createResult('stock_monitor', 'ok', 'รอข้อมูลสต็อก — เปิด Agent พร้อมซิงก์ข้อมูลจากร้านก่อน');
  }
  return checkStock(watchedInventory);
}

export function checkStock(inventory: InventoryItem[]): AgentResult {
  const alerts: StockAlert[] = [];

  for (const item of inventory) {
    if (item.stock <= 0) {
      alerts.push({
        partName: item.name,
        currentStock: item.stock,
        minThreshold: item.minThreshold,
        suggestedOrder: Math.max(item.minThreshold * 2, 5),
        urgency: 'critical',
      });
    } else if (item.stock <= item.minThreshold) {
      const ratio = item.stock / item.minThreshold;
      alerts.push({
        partName: item.name,
        currentStock: item.stock,
        minThreshold: item.minThreshold,
        suggestedOrder: Math.max(item.minThreshold * 2, 5),
        urgency: ratio <= 0.3 ? 'high' : ratio <= 0.6 ? 'medium' : 'low',
      });
    }
  }

  if (alerts.length === 0) {
    return createResult('stock_monitor', 'ok', 'สินค้าทั้งหมดมี stock เพียงพอ');
  }

  const critical = alerts.filter(a => a.urgency === 'critical' || a.urgency === 'high');
  const status = critical.length > 0 ? 'warning' : 'ok';

  return createResult(
    'stock_monitor',
    status,
    `พบ ${alerts.length} รายการสินค้าใกล้หมด (${critical.length} วิกฤต)`,
    alerts,
    critical.map(a => ({
      type: 'notify' as const,
      title: `สินค้าใกล้หมด: ${a.partName}`,
      description: `เหลือ ${a.currentStock} ชิ้น (ขั้นต่ำ ${a.minThreshold}) แนะนำสั่ง ${a.suggestedOrder} ชิ้น`,
      data: a,
      executed: false,
    }))
  );
}

// ============================================================
// Job Monitor Agent
// ============================================================

async function runJobMonitor(): Promise<AgentResult> {
  if (watchedJobs.length === 0) {
    return createResult('job_monitor', 'ok', 'ยังไม่มีคิวงานให้ตรวจ — ซิงก์คิวงานจากร้านก่อน');
  }
  return checkJobs(watchedJobs);
}

export function checkJobs(jobs: ActiveJob[]): AgentResult {
  const alerts: JobAlert[] = [];
  const now = Date.now();

  for (const job of jobs) {
    if (!job.startedAt) continue;

    const started = new Date(job.startedAt).getTime();
    const daysInShop = Math.floor((now - started) / (1000 * 60 * 60 * 24));

    if (job.status === 'waiting_for_parts' && daysInShop > 3) {
      alerts.push({
        jobId: job.id || '',
        customerName: job.customerName || 'ลูกค้า',
        bikeModel: job.bikeModel,
        status: job.status,
        daysInShop,
        alertType: 'waiting_parts',
        message: `งานค้างรออะไหล่ ${daysInShop} วัน`,
      });
    }

    if (job.status === 'repairing' && daysInShop > 7) {
      alerts.push({
        jobId: job.id || '',
        customerName: job.customerName || 'ลูกค้า',
        bikeModel: job.bikeModel,
        status: job.status,
        daysInShop,
        alertType: 'stuck',
        message: `งานซ่อมค้าง ${daysInShop} วัน`,
      });
    }

    if (job.status === 'completed' && daysInShop >= 0) {
      alerts.push({
        jobId: job.id || '',
        customerName: job.customerName || 'ลูกค้า',
        bikeModel: job.bikeModel,
        status: job.status,
        daysInShop,
        alertType: 'needs_delivery',
        message: `งานเสร็จแล้ว รอส่งมอบ`,
      });
    }
  }

  if (alerts.length === 0) {
    return createResult('job_monitor', 'ok', 'ไม่มีงานค้างหรือส่งมอบล่าช้า');
  }

  return createResult(
    'job_monitor',
    'warning',
    `พบ ${alerts.length} งานที่ต้องดำเนินการ`,
    alerts,
    alerts.map(a => ({
      type: 'notify' as const,
      title: a.message,
      description: `${a.customerName} - ${a.bikeModel} (${a.daysInShop} วัน)`,
      data: a,
      executed: false,
    }))
  );
}

// ============================================================
// Auto Repair Agent
// ============================================================

async function runAutoRepair(): Promise<AgentResult> {
  return createResult('auto_repair', 'ok', 'Auto repair agent ready - triggered on new job');
}

export function analyzeSymptoms(bikeModel: string, symptoms: string): AgentResult {
  const lowerSymptoms = symptoms.toLowerCase();
  const suggestions: string[] = [];
  const partsSuggested: string[] = [];
  let detectedIssue = '';

  // 1. PGM-FI & OBD Fault Blinking Codes Detection
  if (lowerSymptoms.includes('7 ครั้ง') || lowerSymptoms.includes('7 เทือ') || lowerSymptoms.includes('โค้ด 7') || lowerSymptoms.includes('code 7')) {
    detectedIssue = 'รหัส MIL 7 ครั้ง: เซนเซอร์อุณหภูมิน้ำมันเครื่อง (EOT) เสียหายหรือสายไฟขาด';
    suggestions.push(
      'ตรวจสายไฟสีชมพู/ขาว และเขียว/ส้ม ที่ขั้วเซนเซอร์ EOT ใกล้เสื้อสูบ',
      'วัดค่าความต้านทานเซนเซอร์ EOT (ค่าปกติ ~2.5kΩ - 2.8kΩ ที่ 20°C)',
      'หากสายไฟปกติ ให้เปลี่ยนเซนเซอร์ EOT และรีเซ็ตกล่อง ECM'
    );
    partsSuggested.push('เซนเซอร์อุณหภูมิน้ำมันเครื่อง EOT', 'โอริงเซนเซอร์ EOT');
  } else if (lowerSymptoms.includes('1 ครั้ง') || lowerSymptoms.includes('โค้ด 1') || lowerSymptoms.includes('code 1')) {
    detectedIssue = 'รหัส MIL 1 ครั้ง: เซนเซอร์วัดแรงดันสัมบูรณ์ท่อร่วมไอดี (MAP) ขัดข้อง';
    suggestions.push('ตรวจปลั๊กและสายไฟชุดเซนเซอร์เรือนลิ้นเร่ง (Sensor Unit)', 'เช็คโอริงคอไอดีรั่วซึม');
    partsSuggested.push('ชุดเซนเซอร์เรือนลิ้นเร่ง');
  } else if (lowerSymptoms.includes('8 ครั้ง') || lowerSymptoms.includes('โค้ด 8') || lowerSymptoms.includes('code 8')) {
    detectedIssue = 'รหัส MIL 8 ครั้ง: เซนเซอร์ตำแหน่งเรือนลิ้นเร่ง (TP Sensor) สัญญาณเพี้ยน';
    suggestions.push('วัดแรงดันสัญญาณ TP ขณะบิดคันเร่ง (ปิดสุด ~0.5V, เปิดสุด ~4.2V)', 'ล้างทำความสะอาดเรือนลิ้นเร่งและตั้งระยะคันเร่งใหม่');
    partsSuggested.push('ชุดเซนเซอร์ TP เรือนลิ้นเร่ง');
  } else if (lowerSymptoms.includes('12 ครั้ง') || lowerSymptoms.includes('โค้ด 12') || lowerSymptoms.includes('code 12')) {
    detectedIssue = 'รหัส MIL 12 ครั้ง: หัวฉีดน้ำมันเชื้อเพลิง (Injector) ไม่ทำงาน';
    suggestions.push('วัดความต้านทานขดลวดหัวฉีด (9-12 โอห์ม)', 'ตรวจเช็คสายไฟขั้วบวกจากรีเลย์หลักมาหัวฉีด');
    partsSuggested.push('หัวฉีดน้ำมันเชื้อเพลิง');
  } else if (lowerSymptoms.includes('21 ครั้ง') || lowerSymptoms.includes('โค้ด 21') || lowerSymptoms.includes('code 21')) {
    detectedIssue = 'รหัส MIL 21 ครั้ง: ออกซิเจนเซนเซอร์ (O2 Sensor) ที่คอท่อไอเสียขัดข้อง';
    suggestions.push('ถอดตรวจคราบเขม่าดำหนาที่ปลาย O2 เซนเซอร์', 'เช็คสายไฟ O2 บริเวณคอท่อไอเสียไม่ให้ขาดหรือไหม้');
    partsSuggested.push('ออกซิเจนเซนเซอร์ (O2 Sensor)');
  }

  // 2. Common Mechanical & Electrical Symptoms
  if (lowerSymptoms.includes('สตาร์ทไม่ติด') || lowerSymptoms.includes('สตาร์ทไม่ได้') || lowerSymptoms.includes('สตาร์ทยาก')) {
    suggestions.push(
      'ตรวจแรงดันไฟแบตเตอรี่ (ต้องไม่ต่ำกว่า 12.4V DC)',
      'วัดแรงดันปั๊มติ๊กในถังเชื้อเพลิง (มาตรฐาน 2.8 - 3.0 Bar หรือ 294 kPa)',
      'ถอดเช็คประกายไฟหัวเทียนและเขี้ยวหัวเทียน (0.8 - 0.9 mm)',
      'ตรวจระยะห่างวาล์วไอดี/ไอเสีย (อาจมีอาการวาล์วยันตอนเครื่องเย็น)'
    );
    partsSuggested.push('หัวเทียนตรงรุ่น', 'แบตเตอรี่แห้ง 12V 5Ah', 'มอเตอร์ปั๊มติ๊ก');
  }

  if (lowerSymptoms.includes('สั่น') || lowerSymptoms.includes('กระตุก') || lowerSymptoms.includes('ออกตัวสั่น')) {
    suggestions.push(
      'ขัดทำความสะอาดหน้าสัมผัสผ้าคลัตช์หลัง 3 ก้อน และผิวด้านในกระโหลกคลัตช์',
      'ตรวจเช็คร่องชามหน้า สภาพเม็ดตุ้มถ่วงน้ำหนัก (ห้ามสึกเป็นเหลี่ยม)',
      'ตรวจสภาพสายพานขับเคลื่อน (รอยแตกแตกลายงา/หน้ากว้างต่ำกว่าเกณฑ์)'
    );
    partsSuggested.push('สายพานแท้ศูนย์', 'เม็ดตุ้มถ่วงน้ำหนัก', 'ผ้าคลัตช์หลัง 3 ก้อน');
  }

  if (lowerSymptoms.includes('ควันขาว') || lowerSymptoms.includes('กินน้ำมันเครื่อง') || lowerSymptoms.includes('ผ่าเครื่อง') || lowerSymptoms.includes('ฟิตเครื่อง')) {
    suggestions.push(
      'ตรวจเช็คแหวนลูกสูบหลวมและรอยขีดข่วนที่กระบอกสูบ',
      'เปลี่ยนยางซีลก้านวาล์วไอดีและไอเสีย (สาเหตุหลักควันขาวตอนสตาร์ท)',
      'ตรวจระยะคลอนของก้านสูบและลูกปืนข้อเหวี่ยง'
    );
    partsSuggested.push('ชุดลูกสูบ+แหวนแท้', 'ซีลก้านวาล์ว', 'ประเก็นชุดใหญ่', 'น้ำมันเครื่อง 4T');
  }

  if (lowerSymptoms.includes('เบรก') || lowerSymptoms.includes('เบรกไม่อยู่') || lowerSymptoms.includes('เบรกลื่น')) {
    suggestions.push(
      'ตรวจความหนาของผ้าดิสก์เบรกหน้า/ก้ามเบรกหลัง (ห้ามบางกว่า 1.5 mm)',
      'ตรวจเช็คความหนาและรอยคดของจานดิสก์เบรก',
      'ตรวจเช็คระดับและไล่ลมน้ำมันเบรก DOT 3/4'
    );
    partsSuggested.push('ผ้าเบรกหน้า/หลัง', 'น้ำมันเบรก DOT 4');
  }

  if (lowerSymptoms.includes('โซ่') || lowerSymptoms.includes('สเตอร์') || lowerSymptoms.includes('โซ่ดัง')) {
    suggestions.push(
      'ตรวจระยะหย่อนของโซ่ขับ (ระยะฟรีมาตรฐาน 20 - 30 mm)',
      'ตรวจปลายฟันสเตอร์หน้าและสเตอร์หลัง (หากแหลมหรือล้มต้องเปลี่ยนทั้งชุด)',
      'หล่อลื่นโซ่ด้วยสเปรย์หล่อลื่นโซ่คุณภาพสูง'
    );
    partsSuggested.push('ชุดโซ่สเตอร์ 428 ข้อหนา');
  }

  if (lowerSymptoms.includes('ไฟ') || lowerSymptoms.includes('ไฟไม่ชาร์จ') || lowerSymptoms.includes('ไฟไม่ติด')) {
    suggestions.push(
      'เช็คแรงดันไฟชาร์จขณะเร่งเครื่องยนต์ (ต้องได้ 14.0V - 14.8V DC)',
      'ตรวจขดลวดมัดไฟ (Stator Coil) และแผ่นชาร์จ/เรกูเรเตอร์',
      'ตรวจฟิวส์เมนและสายไฟกราวด์หลักของตัวถัง'
    );
    partsSuggested.push('แผ่นชาร์จ (Regulator/Rectifier)', 'หลอดไฟ LED/Halogen');
  }

  if (suggestions.length === 0) {
    suggestions.push(
      'ตรวจเช็คแรงดันลมยางและระบบเบรกเบื้องต้น',
      'ตรวจเช็คระดับน้ำมันเครื่องและความสะอาดของไส้กรองอากาศ',
      'นำรถขึ้นแท่นยกลอยเพื่อทดสอบระบบส่งกำลังและฟังเสียงผิดปกติ'
    );
  }

  const issueTitle = detectedIssue || `วิเคราะห์อาการ: ${symptoms.slice(0, 45)}`;

  return createResult(
    'auto_repair',
    'ok',
    `วิเคราะห์ ${bikeModel || 'รถมอเตอร์ไซค์'}: ${issueTitle} (${suggestions.length} ข้อแนะนำ)`,
    [{ bikeModel, symptoms, suggestions, partsSuggested }],
    [{
      type: 'notify' as const,
      title: `แนะนำการตรวจซ่อม: ${bikeModel || 'เคสรถ'}`,
      description: suggestions.slice(0, 2).join(' • '),
      data: { bikeModel, symptoms, suggestions, partsSuggested },
      executed: false,
    }]
  );
}

// ============================================================
// Smart Invoice Agent
// ============================================================

async function runSmartInvoice(): Promise<AgentResult> {
  return createResult('smart_invoice', 'ok', 'Smart invoice agent ready - triggered on invoice creation');
}

export function validateInvoice(bill: PendingSyncItem): AgentResult {
  const alerts: InvoiceAlert[] = [];

  if (!bill.customerName || bill.customerName.trim() === '' || bill.customerName === 'ไม่ระบุ') {
    alerts.push({
      billNo: bill.billNo || bill.id,
      customerName: 'ไม่ระบุ',
      alertType: 'incomplete',
      message: 'ไม่มีชื่อลูกค้า',
      suggestedFix: 'เพิ่มชื่อลูกค้าก่อนบันทึกหรือออกใบเสร็จ',
    });
  }

  if (!bill.bikeModel || bill.bikeModel.trim() === '') {
    alerts.push({
      billNo: bill.billNo || bill.id,
      customerName: bill.customerName || '',
      alertType: 'incomplete',
      message: 'ไม่มีรุ่นรถที่ชัดเจน',
      suggestedFix: 'ระบุรุ่นรถ (เช่น Wave 110i, PCX 160) เพื่ออ้างอิงประวัติงานซ่อม',
    });
  }

  if (!bill.amount || bill.amount <= 0) {
    alerts.push({
      billNo: bill.billNo || bill.id,
      customerName: bill.customerName || '',
      alertType: 'incomplete',
      message: 'ไม่มียอดเงินรวมในบิล (ยอด 0 บาท)',
      suggestedFix: 'ตรวจสอบรายการอะไหล่และค่าแรง คำนวณยอดเงินก่อนบันทึก',
    });
  }

  // Check Rule 5 & Line Items Integrity
  const lineItems: any[] = Array.isArray(bill.items) ? bill.items : [];
  if (lineItems.length > 0) {
    // Check for 0-price parts
    const zeroPriceItems = lineItems.filter(
      (item) => (item.type === 'part' || !item.type) && (!item.price || item.price <= 0)
    );
    if (zeroPriceItems.length > 0) {
      alerts.push({
        billNo: bill.billNo || bill.id,
        customerName: bill.customerName || '',
        alertType: 'price_mismatch',
        message: `มีอะไหล่ราคา 0 บาท จำนวน ${zeroPriceItems.length} รายการ (ผิดกฎข้อ 5)`,
        suggestedFix: `กำหนดราคาขายสำหรับ: ${zeroPriceItems.map(i => i.name).slice(0, 3).join(', ')}`,
      });
    }

    // Check for fake search prefix items
    const fakeSearchItems = lineItems.filter(
      (item) => typeof item.name === 'string' && item.name.startsWith('ค้นหาอะไหล่:')
    );
    if (fakeSearchItems.length > 0) {
      alerts.push({
        billNo: bill.billNo || bill.id,
        customerName: bill.customerName || '',
        alertType: 'price_mismatch',
        message: 'พบรายการอะไหล่ที่ขึ้นต้นด้วย "ค้นหาอะไหล่:" ห้ามนำลงบิลเด็ดขาด',
        suggestedFix: 'ลบรายการค้นหาออก และใส่ชื่ออะไหล่จริงที่ผ่านการยืนยัน',
      });
    }

    // Check for missing labor when mechanical parts are replaced
    const hasMajorParts = lineItems.some(
      (item) => item.type === 'part' && /(ลูกสูบ|วาล์ว|โซ่|สเตอร์|สายพาน|คลัตช์|ผ้าเบรก|ยาง)/.test(item.name || '')
    );
    const hasLabor = lineItems.some(
      (item) => item.type === 'labor' || (item.price > 0 && /(ค่าแรง|ค่าช่าง|ค่าเปลี่ยน|ค่าใส่|ค่าบริการ)/.test(item.name || ''))
    );
    if (hasMajorParts && !hasLabor) {
      alerts.push({
        billNo: bill.billNo || bill.id,
        customerName: bill.customerName || '',
        alertType: 'missing_parts',
        message: 'มีรายการเปลี่ยนอะไหล่หนักแต่ยังไม่ได้คิดค่าแรงช่าง (Missing Labor)',
        suggestedFix: 'เพิ่มรายการค่าแรงเปลี่ยนอะไหล่ตามตารางค่าแรงมาตรฐานร้าน',
      });
    }
  }

  if (alerts.length === 0) {
    return createResult('smart_invoice', 'ok', 'บิลถูกต้อง ครบถ้วน พร้อมบันทึก');
  }

  return createResult(
    'smart_invoice',
    'warning',
    `พบ ${alerts.length} ข้อสังเกตในบิล ${bill.billNo || bill.id}`,
    alerts,
    alerts.map((a) => ({
      type: 'notify' as const,
      title: `บิล ${a.billNo}: ${a.message}`,
      description: a.suggestedFix || '',
      data: a,
      executed: false,
    }))
  );
}

// ============================================================
// Helpers
// ============================================================

function createResult(
  agentId: AgentType,
  status: 'ok' | 'warning' | 'error',
  message: string,
  details?: any[],
  actions?: AgentAction[]
): AgentResult {
  return {
    agentId,
    timestamp: new Date().toISOString(),
    status,
    message,
    details,
    actions,
  };
}
