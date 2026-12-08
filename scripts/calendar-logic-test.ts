/**
 * ชุดทดสอบ "ปฏิทินนัดหมายงานซ่อม" (คิวงานเก็บในเครื่องร้าน) — รันออฟไลน์ 100%
 *
 * ทำไมต้องมี: เครื่องมือนี้มาแทน CalendarModal (Google Calendar) ที่ถูกลบไปเพราะโปรเจกต์ GCP เก่าหาย
 * จุดที่ต้องการันตีทุกครั้งที่แก้โค้ด (เทสต์ต้องไม่ขึ้นกับ "วันนี้คือวันอะไร"):
 *  1. วันที่/เวลาเป็น "เวลาไทย" เสมอ และไม่เพี้ยนเมื่อเครื่องตั้ง timezone อื่น
 *  2. IndexedDB ไม่พร้อม → ถอยไป localStorage อัตโนมัติ ช่างยังจดคิวได้ (ไม่ crash ไม่เงียบ)
 *  3. AI สั่ง open_tool:calendar / schedule_calendar ได้ และทุก action ยังเป็น pending_confirmation
 *     (AI เติมฟอร์มให้เท่านั้น — ช่างต้องกดบันทึกคิวเอง ไม่มี auto-execute)
 *  4. ไม่มีทางเรียก Google Calendar กลับมาโดยบังเอิญ (tool ชื่อ google_* ต้องถูกปฏิเสธ)
 *  5. เบอร์โทร/อีเมลลูกค้า "ไม่หลุด" เข้าบริบทที่ส่งให้ AI (PII อยู่ในเครื่องร้าน)
 *
 * รัน: npm run test:cal
 */
import { onRequestPost as chat } from '../functions/api/chat';
import { validateAndNormalizeAction } from '../src/services/garageActionEngine';
import {
  APPOINTMENT_KIND_LABELS,
  buildAppointmentContext,
  createAppointment,
  deleteAppointment,
  formatThaiDate,
  getAppointmentStats,
  isOverdue,
  listAppointments,
  listUpcoming,
  relativeDayLabel,
  thaiNowTime,
  thaiToday,
  updateAppointment,
} from '../src/services/appointmentService';
import type { RepairAppointmentRecord } from '../src/lib/db';

// ---------- ฮาร์เนสเทสต์ (สไตล์เดียวกับ cf-functions-test.ts) ----------
let pass = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    pass += 1;
  } else {
    failures.push(detail ? `${name} → ${detail}` : name);
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------- localStorage จำลอง (ให้เส้นทางสำรองทำงานใน Node ได้) ----------
const LS_KEY = 'motorboy:repair_appointments_v1';

function installFakeLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  return {
    raw: (): RepairAppointmentRecord[] => {
      try {
        const arr = JSON.parse(store.get(LS_KEY) || '[]');
        return Array.isArray(arr) ? (arr as RepairAppointmentRecord[]) : [];
      } catch {
        return [];
      }
    },
  };
}

// ---------- D1 จำลองแบบย่อที่สุด (ไม่มีตารางก็ได้ — แค่ไม่ให้ฟังก์ชันพัง) ----------
function fakeDb() {
  const makeStmt = (sql: string): any => ({
    bind: () => makeStmt(sql),
    first: async () => sql.includes('INSERT INTO rate_hits') && sql.includes('RETURNING count')
      ? { count: 1 }
      : null,
    all: async () => ({ results: [] }),
    run: async () => ({ meta: {}, success: true }),
  });
  return { prepare: (sql: string) => makeStmt(sql) };
}

function makeCtx(env: any, body: any, url = 'https://shop.example.com/api/chat') {
  return {
    request: new Request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
      body: JSON.stringify(body),
    }),
    env,
    params: {},
    next: async () => new Response('next'),
    waitUntil: (p: Promise<any>) => {
      p.catch(() => {});
    },
  } as any;
}

async function readSse(res: Response): Promise<{ texts: string[]; done: boolean }> {
  const raw = await res.text();
  const texts: string[] = [];
  let done = false;
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('data:')) continue;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') {
      done = true;
      continue;
    }
    try {
      const obj = JSON.parse(payload);
      if (typeof obj.response === 'string') texts.push(obj.response);
      if (typeof obj.delta === 'string') texts.push(obj.delta);
    } catch {
      /* ข้าม heartbeat/บรรทัดที่ไม่ใช่ JSON */
    }
  }
  return { texts, done };
}

async function main() {
  const ls = installFakeLocalStorage();
  const today = thaiToday();

  // ===== 1) เวลาไทย: รูปแบบถูกต้อง และไม่เลื่อนตาม timezone ของเครื่อง =====
  {
    check('thaiToday: รูปแบบ YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(today), today);
    check('thaiNowTime: รูปแบบ HH:mm', /^\d{2}:\d{2}$/.test(thaiNowTime()), thaiNowTime());
    check('thaiToday(±1): พรุ่งนี้ > วันนี้ > เมื่อวาน', thaiToday(1) > today && thaiToday(-1) < today);

    const realTz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // เวลาไทยต้องเดินตาม Asia/Bangkok ไม่ใช่ timezone ของเครื่อง (ช่างพกโน้ตบุ๊กไปต่างประเทศได้)
      const expected = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      check('thaiToday: ยึด Asia/Bangkok แม้เครื่องตั้ง TZ อื่น', thaiToday() === expected, `${thaiToday()} != ${expected}`);
    } finally {
      if (realTz === undefined) delete process.env.TZ;
      else process.env.TZ = realTz;
    }
  }

  // ===== 2) ข้อความแสดงวัน/ป้ายเทียบวัน =====
  {
    const shown = formatThaiDate(today);
    check('formatThaiDate: ขึ้นต้นด้วยชื่อวันภาษาไทย', /^(จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์|อาทิตย์)/.test(shown), shown);
    check('formatThaiDate: ปีเป็น พ.ศ.', /25\d\d/.test(shown), shown);
    check('formatThaiDate: ค่าว่างได้ค่าว่างคืน', formatThaiDate('') === '');
    check('relativeDayLabel: วันนี้', relativeDayLabel(today) === 'วันนี้');
    check('relativeDayLabel: พรุ่งนี้', relativeDayLabel(thaiToday(1)) === 'พรุ่งนี้');
    check('relativeDayLabel: อีก 2 วัน', relativeDayLabel(thaiToday(2)) === 'อีก 2 วัน', relativeDayLabel(thaiToday(2)));
    check('relativeDayLabel: เลยนัด 3 วัน', relativeDayLabel(thaiToday(-3)) === 'เลยนัด 3 วัน', relativeDayLabel(thaiToday(-3)));
    check('relativeDayLabel: เมื่อวานต้องไม่เด้งเป็น "พรุ่งนี้"', !/พรุ่งนี้/.test(relativeDayLabel(thaiToday(-1))));
  }

  // ===== 3) จดคิวผ่านเส้นทางสำรอง (IndexedDB ไม่มีใน Node → ต้องลง localStorage) =====
  let idA = '';
  let idB = '';
  {
    // 3.1 วันที่แบบที่ช่างอาจพิมพ์เอง (พ.ศ. / d-m-Y) ต้องแปลงเป็น YYYY-MM-DD ให้ถูก
    const be = await createAppointment({ date: '26/11/2569', customerName: 'ทดสอบ พ.ศ.' });
    check('create: แปลง พ.ศ. "26/11/2569" → 2026-11-26', be?.date === '2026-11-26', be?.date);
    if (be?.id) await deleteAppointment(be.id);

    const a = await createAppointment({
      date: thaiToday(2),
      time: '9:05 น.',
      customerName: '  สมชาย ใจดี  ',
      phone: '0812345678',
      licensePlate: '1กข 1234 กรุงเทพมหานคร',
      bikeModel: 'Honda Wave 110i',
      kind: 'drop_off',
      note: 'รออะไหล่ผ้าเบรกมาส่ง',
    });
    idA = a?.id || '';
    check('create: คืน record พร้อม id ขึ้นต้น apt_', Boolean(a && a.id.startsWith('apt_')), a?.id);
    check('create: เวลา "9:05 น." → 09:05', a?.time === '09:05', a?.time);
    check('create: ตัดช่องว่างหัวท้ายชื่อลูกค้า', a?.customerName === 'สมชาย ใจดี', a?.customerName);
    check('create: เก็บเบอร์/ทะเบียน/รุ่นรถครบ', a?.phone === '0812345678' && a?.licensePlate?.startsWith('1กข 1234') && a?.bikeModel === 'Honda Wave 110i', JSON.stringify(a));
    check('create: สถานะเริ่มต้น scheduled', a?.status === 'scheduled');
    check('create: ที่มา manual (ช่างจดเอง)', a?.source === 'manual');
    check('create: createdAt/updatedAt เป็น ISO', /^\d{4}-\d{2}-\d{2}T/.test(String(a?.createdAt)), String(a?.createdAt));
    check('storage: ลง localStorage สำรองทันที', ls.raw().length === 1, String(ls.raw().length));

    // 3.2 ฟอร์มว่างๆ ต้องไม่พัง (ช่างรีบจด)
    const b = await createAppointment({ customerName: 'ไม่บอกวัน', kind: 'other' });
    idB = b?.id || '';
    check('create: ไม่บอกวัน → ใช้วันนี้', b?.date === today, b?.date);
    check('create: ไม่บอกเวลา → time ว่าง (ช่างเลือกเองทีหลัง)', b?.time === '', JSON.stringify(b?.time));

    const anon = await createAppointment({});
    check('create: ไม่บอกชื่อ → "ลูกค้าหน้าร้าน"', anon?.customerName === 'ลูกค้าหน้าร้าน', anon?.customerName);
    if (anon?.id) await deleteAppointment(anon.id);

    // 3.3 ค่าที่ AI/ผู้ใช้ส่งมามั่ว ต้องถูกตัดขอบ
    const wild = await createAppointment({ customerName: 'เวลาแปลก', date: today, time: '25:99', kind: 'pick_up', source: 'ai_confirmed' });
    check('create: เวลาเกินจริง (25:99) ไม่ถูกเก็บตามนั้น', wild !== null && wild.time !== '25:99', wild?.time);
    check('create: บันทึกที่มา ai_confirmed', wild?.source === 'ai_confirmed');
    if (wild?.id) await deleteAppointment(wild.id);

    const junk = await createAppointment({ customerName: 'x'.repeat(400), note: 'n'.repeat(3000), phone: 'p'.repeat(200), licensePlate: 'l'.repeat(200), bikeModel: 'm'.repeat(300) });
    check('create: ชื่อลูกค้าถูกจำกัด 160 ตัวอักษร', junk?.customerName.length === 160, String(junk?.customerName.length));
    check('create: โน้ตถูกจำกัด 1000 ตัวอักษร', junk?.note?.length === 1000, String(junk?.note?.length));
    check('create: เบอร์/ทะเบียน/รุ่นรถถูกจำกัดความยาว', junk?.phone?.length === 40 && junk?.licensePlate?.length === 40 && junk?.bikeModel?.length === 120, `${junk?.phone?.length}/${junk?.licensePlate?.length}/${junk?.bikeModel?.length}`);
    if (junk?.id) await deleteAppointment(junk.id);
  }

  // ===== 4) อ่าน/เรียง/กรองคิว + ตัวเลขสรุป =====
  const past = await createAppointment({ customerName: 'ค้างนัด', date: thaiToday(-2), time: '08:00', kind: 'follow_up' });
  const far = await createAppointment({ customerName: 'นัดไกล', date: thaiToday(30), time: '13:00', kind: 'service' });
  const done = await createAppointment({ customerName: 'เสร็จแล้ว', date: today, time: '07:00', kind: 'drop_off' });
  const cancelled = await createAppointment({ customerName: 'ลูกค้ายกเลิก', date: thaiToday(1), time: '10:00', kind: 'pick_up' });
  if (done) await updateAppointment(done.id, { status: 'done', completedAt: new Date().toISOString() });
  if (cancelled) await updateAppointment(cancelled.id, { status: 'cancelled' });
  {
    const all = await listAppointments();
    check('list: อ่านคิวกลับได้ครบ 6 รายการ', all.length === 6, String(all.length));
    check('list: เรียงจากวัน+เวลาเก่า → ใหม่', all.every((x, i) => i === 0 || `${all[i - 1].date}T${all[i - 1].time || '00:00'}` <= `${x.date}T${x.time || '00:00'}`), all.map((x) => x.date).join(','));
    check('list: จำกัดจำนวนรายการได้ (กันตารางโตไม่จบ)', (await listAppointments(3)).length === 3);

    const stats = await getAppointmentStats();
    check('stats: คิววันนี้ = 1 (เฉพาะ scheduled)', stats.today === 1, JSON.stringify(stats));
    check('stats: ค้างนัด = 1 (เลยวันนัดยังไม่ปิดงาน)', stats.overdue === 1, JSON.stringify(stats));
    check('stats: 7 วันข้างหน้า = 1', stats.next7Days === 1, JSON.stringify(stats));
    check('stats: เสร็จสัปดาห์นี้ = 1', stats.doneThisWeek === 1, JSON.stringify(stats));
    check('stats: ยกเลิก = 1', stats.cancelled === 1, JSON.stringify(stats));
    check('stats: total = 6', stats.total === 6, JSON.stringify(stats));

    check('isOverdue: นัดเมื่อวาน = ค้าง', isOverdue(past as RepairAppointmentRecord));
    check('isOverdue: ปิดงานแล้วไม่ค้าง', !isOverdue({ ...(past as RepairAppointmentRecord), status: 'done' }));
    check('isOverdue: ยกเลิกแล้วไม่ค้าง', !isOverdue({ ...(past as RepairAppointmentRecord), status: 'cancelled' }));
    check('isOverdue: นัดอนาคตไม่ค้าง', !isOverdue(far as RepairAppointmentRecord));
    check('isOverdue: วันนี้แต่ยังไม่ถึงเวลา = ไม่ค้าง', !isOverdue({ ...(done as RepairAppointmentRecord), status: 'scheduled', date: today, time: '23:59' }));

    const upcoming = await listUpcoming();
    check('upcoming: ไม่รวมงานที่เสร็จ/ยกเลิก', upcoming.every((u) => u.status === 'scheduled'), upcoming.map((u) => u.status).join(','));
    check('upcoming: รวมคิวค้างนัดให้ช่างเห็นก่อน', upcoming.some((u) => u.id === past?.id), upcoming.map((u) => u.date).join(','));
    check('upcoming: รวมคิววันนี้ + คิวข้างหน้า', upcoming.some((u) => u.id === idB) && upcoming.some((u) => u.id === idA) && upcoming.some((u) => u.id === far?.id), String(upcoming.length));
    check('upcoming: เรียงใกล้สุดก่อน', upcoming.length >= 2 && upcoming[0].date <= upcoming[upcoming.length - 1].date, upcoming.map((u) => u.date).join(','));
  }

  // ===== 5) บริบทที่ส่งให้ AI: อ่านเข้าใจได้ และ "ไม่มีข้อมูลส่วนตัวเกินจำเป็น" =====
  {
    const ctx = await buildAppointmentContext(6);
    const joined = ctx.join(' | ');
    check('context: มีรายการนัดให้ AI อ้างอิง', ctx.length >= 1, JSON.stringify(ctx));
    check('context: ใส่ป้ายชนิดงานภาษาไทย', ctx.some((line) => Object.values(APPOINTMENT_KIND_LABELS).some((label) => line.includes(label))), joined);
    check('context: ใส่ชื่อลูกค้า + รุ่นรถ + ทะเบียน', joined.includes('สมชาย') && joined.includes('Wave 110i') && joined.includes('1กข 1234'), joined);
    check('context: ระบุว่าคิวไหนเลยนัดแล้ว', joined.includes('เลยนัดแล้ว'), joined);
    check('context: ไม่หลุดเบอร์โทรลูกค้าให้ AI', !joined.includes('0812345678'), joined);
    check('context: ไม่หลุดอีเมล', !/@/.test(joined), joined);
    check('context: จำกัดจำนวนรายการตาม maxItems', (await buildAppointmentContext(2)).length === 2);
  }

  // ===== 6) แก้ไข/เลื่อนนัด/ลบ =====
  {
    await sleep(10);
    check('update: เลื่อนนัด +1 วันได้', await updateAppointment(idA, { date: thaiToday(3) }));
    const afterUpdate = (await listAppointments()).find((x) => x.id === idA);
    check('update: วันใหม่ถูกบันทึก', afterUpdate?.date === thaiToday(3), afterUpdate?.date);
    check('update: updatedAt เดินหน้าจาก createdAt', String(afterUpdate?.updatedAt) > String(afterUpdate?.createdAt), `${afterUpdate?.createdAt} → ${afterUpdate?.updatedAt}`);

    check('update: ปิดงาน + บันทึกเวลาเสร็จ', await updateAppointment(idB, { status: 'done', completedAt: new Date().toISOString() }));
    const afterDone = (await listAppointments()).find((x) => x.id === idB);
    check('update: งานที่ปิดแล้วหายจาก upcoming', !(await listUpcoming()).some((u) => u.id === idB), String(afterDone?.status));

    check('delete: ลบคิวได้', await deleteAppointment(idB));
    const left = await listAppointments();
    check('delete: เหลือเฉพาะรายการที่ไม่ได้ลบ', !left.some((x) => x.id === idB) && left.some((x) => x.id === idA), String(left.length));
    check('storage: จำนวนใน localStorage ตรงกับที่อ่านได้', ls.raw().length === left.length, `${ls.raw().length} vs ${left.length}`);

    for (const x of left) await deleteAppointment(x.id);
    check('delete: ลบหมดแล้วตารางว่าง', (await listAppointments()).length === 0);
    check('stats: ตารางว่าง → ตัวเลขเป็น 0 ทั้งหมด', Object.values(await getAppointmentStats()).every((n) => n === 0), JSON.stringify(await getAppointmentStats()));
    check('context: ว่างเมื่อไม่มีคิว (AI จะได้ไม่มโน)', (await buildAppointmentContext()).length === 0);
  }

  // ===== 7) เครื่องมือ AI: เปิดปฏิทิน + เสนอนัด (ต้องไม่ผูก Google) =====
  {
    const openTool = validateAndNormalizeAction({ action: 'open_tool', data: { tool: 'calendar' }, title: 'เปิดปฏิทินนัดหมายงานซ่อม' });
    check('AI: open_tool calendar ผ่านการตรวจ', openTool !== null);
    check('AI: open_tool calendar เป็น pending_confirmation (ช่างกดเอง)', openTool?.status === 'pending_confirmation', openTool?.status);
    check('AI: alias appointment / SCHEDULE ใช้ได้ (ไม่สนตัวพิมพ์)',
      validateAndNormalizeAction({ action: 'open_tool', data: { tool: 'appointment' } }) !== null &&
      validateAndNormalizeAction({ action: 'open_tool', data: { tool: 'SCHEDULE' } }) !== null);
    check('AI: ปฏิเสธ google_calendar (ไม่แอบกลับไปพึ่ง Google)', validateAndNormalizeAction({ action: 'open_tool', data: { tool: 'google_calendar' } }) === null);
    check('AI: ปฏิเสธ tool มั่ว', validateAndNormalizeAction({ action: 'open_tool', data: { tool: 'drop_database' } }) === null);
    check('AI: ปฏิเสธ action มั่ว', validateAndNormalizeAction({ action: 'wipe_everything' }) === null);
  }

  {
    const sched = validateAndNormalizeAction({
      action: 'schedule_calendar',
      title: 'นัดรับรถ: คุณสมชาย',
      summary: 'นัดพรุ่งนี้ 09:00 น.',
      data: { date: thaiToday(1), time: '09:00', customerName: 'สมชาย', phone: '0812345678', licensePlate: '1กข 1234', bikeModel: 'Wave 110i', kind: 'pick_up', note: 'รออะไหล่' },
    });
    check('AI: schedule_calendar ผ่านการตรวจ', sched !== null);
    check('AI: schedule_calendar เป็น pending_confirmation เสมอ (ห้าม auto-execute)', sched?.status === 'pending_confirmation', sched?.status);
    check('AI: เก็บวัน/เวลา/ชนิดงานตามที่ช่างบอก', sched?.data?.date === thaiToday(1) && sched?.data?.time === '09:00' && sched?.data?.kind === 'pick_up', JSON.stringify(sched?.data));
    check('AI: เก็บชื่อ/เบอร์/ทะเบียน/รุ่นรถไว้เติมฟอร์ม', sched?.data?.customerName === 'สมชาย' && sched?.data?.phone === '0812345678', JSON.stringify(sched?.data));

    const messy = validateAndNormalizeAction({
      action: 'schedule_calendar',
      data: { date: 'พรุ่งนี้บ่ายสอง', time: 'บ่ายสอง', kind: 'party', customerName: '   ', note: 'x'.repeat(900), phone: 12345, bikeModel: { evil: true } },
    });
    check('AI: วัน/เวลาที่แปลไม่ออก → ทิ้งเป็นค่าว่าง (ห้ามเดา)', messy?.data?.date === '' && messy?.data?.time === '', JSON.stringify(messy?.data));
    check('AI: kind มั่ว → drop_off', messy?.data?.kind === 'drop_off', String(messy?.data?.kind));
    check('AI: ชื่อว่าง → undefined (ฟอร์มจะบังคับกรอก)', !messy?.data?.customerName, String(messy?.data?.customerName));
    check('AI: โน้ตถูกตัด 300 ตัวอักษร', String(messy?.data?.note || '').length === 300, String(String(messy?.data?.note || '').length));
    check('AI: ค่าที่ไม่ใช่ string ถูกทิ้ง (กัน payload แปลก)', messy?.data?.phone === undefined && messy?.data?.bikeModel === undefined, JSON.stringify(messy?.data));
    check('AI: ไม่มี title → ใช้ชื่อไทยเริ่มต้น',
      validateAndNormalizeAction({ action: 'schedule_calendar', data: {} })?.title === 'นัดหมายงานซ่อมในปฏิทินร้าน',
      String(validateAndNormalizeAction({ action: 'schedule_calendar', data: {} })?.title));
  }

  // ===== 8) ฝั่ง Cloudflare: ไม่มี AI ตัวไหนตอบได้ ก็ยังเล่าคิวงานจาก storeContext ได้ =====
  {
    const envNoAi = { DB: fakeDb(), GEMINI_MODEL: 'gemini-2.5-flash' };
    const res: any = await chat(makeCtx(envNoAi, {
      message: 'พรุ่งนี้มีคิวกี่คัน',
      dialect: 'auto',
      storeContext: {
        appointments: {
          today: 2,
          overdue: 1,
          next7Days: 4,
          upcoming: [
            `นัดรับรถเข้าอู่: สมชาย รถ Wave 110i — ${formatThaiDate(today)} เวลา 09:00 น.`,
            `นัดส่งรถให้ลูกค้า: มาลี — ${formatThaiDate(thaiToday(1))} เวลา 15:30 น.`,
          ],
        },
      },
    }));
    check('CF: ตอบ 200 แม้ไม่มี AI', res.status === 200, `status=${res.status}`);
    const { texts, done } = await readSse(res);
    const joined = texts.join('');
    check('CF: ปิดท้ายด้วย [DONE]', done);
    check('CF: โหมดสำรองเล่าคิวงานจากข้อมูลจริงได้', /มื้อนี้ 2 คิว/.test(joined) && /สมชาย/.test(joined), joined.slice(0, 200));
    check('CF: เตือนเรื่องงานเลยนัด', /เลยนัด/.test(joined), joined.slice(0, 200));
    check('CF: ไม่หลุด error ดิบให้ช่างเห็น', !/TypeError|is not a function|undefined is not/.test(joined), joined.slice(0, 120));

    const empty: any = await chat(makeCtx(envNoAi, {
      message: 'มีคิวอะไรบ้าง',
      dialect: 'auto',
      storeContext: { appointments: { today: 0, overdue: 0, next7Days: 0, upcoming: [] } },
    }));
    const emptyText = (await readSse(empty)).texts.join('');
    check('CF: ไม่มีคิว → บอกตรงๆ ว่าไม่มี (ไม่มโนคิว)', /บ่มีคิว/.test(emptyText), emptyText.slice(0, 160));
    check('CF: ชี้ทางไปปฏิทินนัดหมายงานซ่อม', /ปฏิทินนัดหมายงานซ่อม/.test(emptyText), emptyText.slice(0, 160));

    const isan: any = await chat(makeCtx(envNoAi, {
      message: 'มื้อนี้มีคิวหยังแน่',
      dialect: 'isan',
      storeContext: { appointments: { today: 1, overdue: 0, next7Days: 0, upcoming: ['นัดรับรถเข้าอู่: บุญมี — วันนี้ เวลา 10:00 น.'] } },
    }));
    const isanText = (await readSse(isan)).texts.join('');
    check('CF: สำเนียงอีสานตอบอีสาน + ตัวเลขคิวถูก', /เด้อ/.test(isanText) && /มื้อนี้ 1 คิว/.test(isanText), isanText.slice(0, 160));

    const noCtx: any = await chat(makeCtx(envNoAi, { message: 'สวัสดีครับ' }));
    const greet = (await readSse(noCtx)).texts.join('');
    check('CF: ไม่มี storeContext ก็ยังทักทายได้ปกติ (ไม่พัง)', /สวัสดี/.test(greet), greet.slice(0, 120));

    const noCtxQueue: any = await chat(makeCtx(envNoAi, { message: 'วันนี้มีคิวกี่คัน' }));
    const noCtxText = (await readSse(noCtxQueue)).texts.join('');
    check('CF: ถามคิวแต่ไม่มีข้อมูลคิว → ไม่แต่งตัวเลข (ตอบโหมดสำรองปกติ)', !/\d+ คิว/.test(noCtxText), noCtxText.slice(0, 160));
  }

  console.log(`\n🗓️  ปฏิทินนัดหมายงานซ่อม (คิวในเครื่องร้าน): ${pass} passed, ${failures.length} failed\n`);
  if (failures.length) {
    for (const f of failures) console.log(`  ❌ ${f}`);
    console.log('');
    process.exit(1);
  }
  console.log('  ✅ ผ่านครบ — คิวงานยังเก็บในเครื่องร้าน ไม่พึ่ง Google\n');
}

main().catch((err) => {
  console.error('\nชุดเทสต์ปฏิทินพังระหว่างรัน:', err);
  process.exit(1);
});
