/**
 * Privacy boundary helpers for text sent to external AI/search providers.
 *
 * These helpers run only on the request path, keep identifier sources in memory, and return
 * redacted copies. They intentionally do not log or persist the source values.
 */
export type AiTextRedactor = (text: string) => string;

type IdentifierKind = 'name' | 'phone' | 'plate';
interface PrivateIdentifier {
  value: string;
  kind: IdentifierKind;
  replacement: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function replaceLiteralInsensitive(input: string, needle: string, replacement: string): string {
  const search = needle.toLocaleLowerCase();
  if (!search) return input;
  const source = input.toLocaleLowerCase();
  let output = '';
  let cursor = 0;
  let index = source.indexOf(search, cursor);
  while (index >= 0) {
    output += input.slice(cursor, index) + replacement;
    cursor = index + needle.length;
    index = source.indexOf(search, cursor);
  }
  return output + input.slice(cursor);
}

function normalizeKey(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function isPersonContext(path: string[]): boolean {
  return path.some((part) => /^(?:customer|customers|client|clients|activejob|job|appointment|appointments|upcoming|contact|contacts)$/i.test(part));
}

function collectTextNames(text: string, add: (value: unknown, kind: IdentifierKind) => void): void {
  // User-authored labels are a strong indication that the following token is a person's name.
  for (const match of text.matchAll(/(?:ชื่อลูกค้า|ชื่อติดต่อ|ชื่อผู้ติดต่อ|ลูกค้าชื่อ|customer\s*name|contact\s*name|(?:ลูกค้า|customer|client)\s*[:：=])\s*(?:(?:คือ)\s*)?([\p{L}\p{M}][\p{L}\p{M}'’.-]{1,30}(?:\s+(?!(?:ที่อยู่|เบอร์|โทร|ทะเบียน|รถ|นัด|อายุ|อาการ|รุ่น))[\p{L}\p{M}][\p{L}\p{M}'’.-]{1,30})?)/giu)) {
    add(match[1], 'name');
  }
  for (const match of text.matchAll(/(?:ลูกค้าชื่อ|ชื่อลูกค้า)([\p{L}\p{M}]{2,20}(?:\s+(?!(?:ที่อยู่|เบอร์|โทร|ทะเบียน|รถ|นัด|อายุ|อาการ|รุ่น))[\p{L}\p{M}]{2,20})?)/gu)) {
    add(match[1], 'name');
  }
  // Titles with a space are clear. Attached "คุณX" is only inferred when a contact/action word
  // follows, avoiding false positives such as the ordinary word "คุณภาพ".
  for (const match of text.matchAll(/(?:นาย|นางสาว|นาง)\s*(?!กรัฐมนตรี)([\u0E01-\u0E5A]{2,20})(?=(?:\s|[,;.!?]|โทร|เบอร์|ทะเบียน|รถ|มา|มี|เป็น|ครับ|ค่ะ|ชื่อ|ติดต่อ|$))/gu)) {
    add(match[1], 'name');
  }
  for (const match of text.matchAll(/คุณ\s+([\u0E01-\u0E5A]{2,20})(?=(?:\s|[,;.!?]|โทร|เบอร์|ทะเบียน|รถ|มา|มี|เป็น|ครับ|ค่ะ|ชื่อ|ติดต่อ|$))/gu)) {
    add(match[1], 'name');
  }
  for (const match of text.matchAll(/คุณ([\u0E01-\u0E5A]{2,20})(?=\s+(?:โทร|เบอร์|ทะเบียน|รถ|ติดต่อ|นัด))/gu)) {
    add(match[1], 'name');
  }
  for (const match of text.matchAll(/(?:นัด[^:：]{0,40}[:：]\s*)([^,;()\n]{2,60}?)(?=\s+(?:รถ|ทะเบียน|เบอร์|โทร)\b)/gu)) {
    const candidate = match[1].trim();
    if (candidate && !/^(?:ลูกค้าหน้าร้าน|ไม่ระบุ|ไม่มี)$/u.test(candidate)) add(candidate, 'name');
  }
}

/** Create a redactor from local-only records, histories, or memory objects. */
export function createAiTextRedactor(...privateSources: unknown[]): AiTextRedactor {
  const identifiers = new Map<string, PrivateIdentifier>();
  const add = (value: unknown, kind: IdentifierKind) => {
    if (typeof value !== 'string' && typeof value !== 'number') return;
    const text = String(value).trim();
    if (Array.from(text).length < 2 || text.length > 120) return;
    const key = `${kind}:${text.toLocaleLowerCase()}`;
    if (!identifiers.has(key)) {
      const replacement = kind === 'name' ? '[ชื่อลูกค้า]' : kind === 'phone' ? '[เบอร์โทร]' : '[ทะเบียนรถ]';
      identifiers.set(key, { value: text, kind, replacement });
    }
  };

  const visit = (value: unknown, path: string[], depth: number, budget: { left: number }, seen: WeakSet<object>) => {
    if (budget.left <= 0 || depth > 6 || value == null) return;
    if (typeof value === 'string') {
      collectTextNames(value.slice(0, 16_000), add);
      return;
    }
    if (typeof value !== 'object' || seen.has(value as object)) return;
    seen.add(value as object);
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 120)) {
        budget.left--;
        visit(item, path, depth + 1, budget, seen);
        if (budget.left <= 0) break;
      }
      return;
    }

    for (const [key, child] of Object.entries(value as Record<string, unknown>).slice(0, 120)) {
      budget.left--;
      const normalized = normalizeKey(key);
      const nextPath = [...path, key];
      if (/^(?:customername|clientname|contactname|fullname|displayname|name)$/i.test(normalized)) {
        if (normalized !== 'name' || isPersonContext(path)) add(child, 'name');
      }
      if (/^(?:phone|phonenumber|mobile|mobilenumber|telephone|tel|customerphone|contactphone)$/i.test(normalized)) {
        add(child, 'phone');
      }
      if (/^(?:licenseplate|plate|platenumber|registration|registrationnumber|vehicleplate|customerplate)$/i.test(normalized)) {
        add(child, 'plate');
      }
      visit(child, nextPath, depth + 1, budget, seen);
      if (budget.left <= 0) break;
    }
  };

  const budget = { left: 5_000 };
  const seen = new WeakSet<object>();
  for (const source of privateSources) visit(source, [], 0, budget, seen);

  const orderedIdentifiers = [...identifiers.values()].sort((a, b) => b.value.length - a.value.length);
  return (input: string) => {
    let output = input;
    for (const identifier of orderedIdentifiers) {
      if (identifier.kind === 'phone') {
        const digits = identifier.value.replace(/\D/g, '');
        const variants = new Set<string>();
        if (digits.length >= 7 && digits.length <= 15) {
          variants.add(digits);
          if (digits.startsWith('66') && digits.length >= 10) variants.add(`0${digits.slice(2)}`);
          if (digits.startsWith('0') && digits.length >= 9) variants.add(`66${digits.slice(1)}`);
        }
        if (!variants.size) output = replaceLiteralInsensitive(output, identifier.value, identifier.replacement);
        for (const variant of variants) {
          const pattern = variant.split('').join('[\\s().-]*');
          output = output.replace(new RegExp(`(^|[^0-9])(${pattern})(?![0-9])`, 'gu'), `$1${identifier.replacement}`);
        }
      } else {
        output = replaceLiteralInsensitive(output, identifier.value, identifier.replacement);
        if (identifier.kind === 'plate') {
          const compact = identifier.value.replace(/[\s-]+/g, '');
          if (compact && compact !== identifier.value) output = replaceLiteralInsensitive(output, compact, identifier.replacement);
        }
      }
    }

    return output
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, '[อีเมล]')
      .replace(/((?:ชื่อลูกค้า|ชื่อติดต่อ|ชื่อผู้ติดต่อ|ลูกค้าชื่อ|customer\s*name|contact\s*name)\s*(?:(?:คือ|[:：=])\s*|\s+)|(?:ลูกค้า|customer|client)\s*[:：=]\s*)([\p{L}\p{M}][\p{L}\p{M}'’.-]{1,30}(?:\s+(?!(?:ที่อยู่|เบอร์|โทร|ทะเบียน|รถ|นัด|อายุ|อาการ|รุ่น))[\p{L}\p{M}][\p{L}\p{M}'’.-]{1,30})?)/giu, '$1[ชื่อลูกค้า]')
      .replace(/((?:ลูกค้าชื่อ|ชื่อลูกค้า))([\p{L}\p{M}]{2,20}(?:\s+(?!(?:ที่อยู่|เบอร์|โทร|ทะเบียน|รถ|นัด|อายุ|อาการ|รุ่น))[\p{L}\p{M}]{2,20})?)/gu, '$1[ชื่อลูกค้า]')
      .replace(/((?:นาย|นางสาว|นาง)\s*)(?!กรัฐมนตรี)([\u0E01-\u0E5A]{2,20})(?=(?:\s|[,;.!?]|โทร|เบอร์|ทะเบียน|รถ|มา|มี|เป็น|ครับ|ค่ะ|ชื่อ|ติดต่อ|$))/gu, '$1[ชื่อลูกค้า]')
      .replace(/(คุณ\s+)([\u0E01-\u0E5A]{2,20})(?=(?:\s|[,;.!?]|โทร|เบอร์|ทะเบียน|รถ|มา|มี|เป็น|ครับ|ค่ะ|ชื่อ|ติดต่อ|$))/gu, '$1[ชื่อลูกค้า]')
      .replace(/((?:ที่อยู่|บ้านเลขที่|address|home\s*address)\s*(?:(?:คือ|[:：=])\s*|\s+))[^,;\n]{5,120}/giu, '$1[ที่อยู่]')
      .replace(/((?:เบอร์(?:โทร(?:ศัพท์)?)?|โทร(?:ศัพท์)?|มือถือ|phone|telephone|tel)\s*(?:(?:คือ|[:：=])\s*)?)(\+?[\d][\d\s().-]{6,18}\d)/giu, '$1[เบอร์โทร]')
      .replace(/(^|[^0-9])((?:\+?66|0)(?:[\s().-]*\d){8,10})(?![0-9])/gu, '$1[เบอร์โทร]')
      .replace(/((?:ทะเบียนรถ|ป้ายทะเบียน|ทะเบียน|license\s*plate|plate\s*(?:number|no\.?)?)\s*(?:(?:คือ|[:：=])\s*)?)(?:\d{1,2}\s*)?[ก-ฮ]{1,3}\s*[- ]?\s*\d{1,4}/giu, '$1[ทะเบียนรถ]')
      .replace(/(^|[^\p{L}\p{N}])((?:\d{1,2}\s*)?[ก-ฮ]{1,3}\s*[- ]\s*\d{3,4})(?!\p{L}|\p{N})/giu, '$1[ทะเบียนรถ]')
      .replace(/(^|[^\p{L}\p{N}])((?:\d{1,2}\s*)?[ก-ฮ]{1,3}\s+\d{3,4})(?!\p{L}|\p{N})/giu, '$1[ทะเบียนรถ]');
  };
}

/** Redact generic PII from a single string without preserving the source elsewhere. */
export function redactAiText(value: unknown, ...privateSources: unknown[]): string {
  if (typeof value !== 'string') return '';
  return createAiTextRedactor(...privateSources)(value);
}

/** Project chat history for public providers: only recent user/assistant text survives. */
export function projectPublicAiHistory(
  value: unknown,
  redact: AiTextRedactor,
  maxMessages = 6,
  maxLength = 1_500,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(value)) return [];
  return value.slice(-maxMessages).flatMap((raw) => {
    if (!isRecord(raw) || (raw.role !== 'user' && raw.role !== 'assistant') || typeof raw.content !== 'string') return [];
    const content = redact(raw.content.slice(0, maxLength + 256).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim())
      .slice(0, maxLength)
      .trim();
    return content ? [{ role: raw.role, content }] : [];
  });
}
