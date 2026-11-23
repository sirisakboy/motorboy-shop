/**
 * Background Voice Translation & Phonetic Pinyin Bridge for Workshop Hands-Free Mode
 *
 * Runs silently behind the scenes to improve Thai / Isan / technical-loanword accuracy
 * before sending spoken commands to the AI, without exposing raw STT errors or pinyin in the UI.
 */

export interface VoicePhoneticContext {
  rawTranscript: string;
  normalizedText: string;
  phoneticPinyin: string;
  detectedHints: string[];
  mode: 'hands-free' | 'voice-call';
}

const THAI_INITIAL_MAP: Record<string, string> = {
  ก: 'k',
  ข: 'kh',
  ฃ: 'kh',
  ค: 'kh',
  ฅ: 'kh',
  ฆ: 'kh',
  ง: 'ng',
  จ: 'j',
  ฉ: 'ch',
  ช: 'ch',
  ซ: 's',
  ฌ: 'ch',
  ญ: 'y',
  ฎ: 'd',
  ฏ: 't',
  ฐ: 'th',
  ฑ: 'th',
  ฒ: 'th',
  ณ: 'n',
  ด: 'd',
  ต: 't',
  ถ: 'th',
  ท: 'th',
  ธ: 'th',
  น: 'n',
  บ: 'b',
  ป: 'p',
  ผ: 'ph',
  ฝ: 'f',
  พ: 'ph',
  ฟ: 'f',
  ภ: 'ph',
  ม: 'm',
  ย: 'y',
  ร: 'r',
  ล: 'l',
  ว: 'w',
  ศ: 's',
  ษ: 's',
  ส: 's',
  ห: 'h',
  ฬ: 'l',
  อ: '',
  ฮ: 'h',
};

const THAI_FINAL_MAP: Record<string, string> = {
  ก: 'k',
  ข: 'k',
  ค: 'k',
  ฆ: 'k',
  ง: 'ng',
  จ: 't',
  ฉ: 't',
  ช: 't',
  ซ: 't',
  ฌ: 't',
  ญ: 'n',
  ฎ: 't',
  ฏ: 't',
  ฐ: 't',
  ฑ: 't',
  ฒ: 't',
  ณ: 'n',
  ด: 't',
  ต: 't',
  ถ: 't',
  ท: 't',
  ธ: 't',
  น: 'n',
  บ: 'p',
  ป: 'p',
  ผ: 'p',
  พ: 'p',
  ฟ: 'p',
  ภ: 'p',
  ม: 'm',
  ย: 'i',
  ร: 'n',
  ล: 'n',
  ว: 'o',
  ศ: 't',
  ษ: 't',
  ส: 't',
  ฬ: 'n',
};

const LEADING_VOWELS = new Set(['เ', 'แ', 'โ', 'ใ', 'ไ']);
const TONE_AND_SILENT = new Set(['่', '้', '๊', '๋', '์', 'ๆ', 'ฯ']);
const ABOVE_BELOW_VOWELS: Record<string, string> = {
  'ั': 'a',
  'ิ': 'i',
  'ี': 'ii',
  'ึ': 'ue',
  'ื': 'uee',
  'ุ': 'u',
  'ู': 'uu',
  '็': 'e',
};
const FOLLOW_VOWELS: Record<string, string> = {
  'ะ': 'a',
  'า': 'aa',
  'ำ': 'am',
};

const isThaiConsonant = (ch: string): boolean => Object.prototype.hasOwnProperty.call(THAI_INITIAL_MAP, ch);

/**
 * Converts a Thai/mixed phrase into a readable phonetic pinyin-style romanization
 * so the AI can reconstruct intended motorcycle terms from sound even when STT misspells them.
 */
export function toThaiPhoneticPinyin(input: string): string {
  if (!input) return '';

  // Remove thanthakhat (silent final letter + ์, e.g. วาล์ว -> วาว, คลัตช์ -> คลัต)
  const cleaned = input
    .replace(/[\u0E01-\u0E2E]\u0E4C/g, '')
    .replace(/\u0E4C/g, '')
    .trim();

  const tokens = cleaned.split(/\s+/);
  const outTokens: string[] = [];

  for (const token of tokens) {
    if (!token) continue;
    // Non-Thai tokens (English / numbers) pass through cleanly
    if (!/[\u0E00-\u0E7F]/.test(token)) {
      outTokens.push(token.toLowerCase());
      continue;
    }

    const syllables: string[] = [];
    let i = 0;

    while (i < token.length) {
      const ch = token[i];

      // Handle embedded ASCII/digits inside a token
      if (!/[\u0E00-\u0E7F]/.test(ch)) {
        let ascii = '';
        while (i < token.length && !/[\u0E00-\u0E7F]/.test(token[i])) {
          ascii += token[i];
          i++;
        }
        if (ascii) syllables.push(ascii.toLowerCase());
        continue;
      }

      let leadVowel = '';
      if (LEADING_VOWELS.has(ch)) {
        leadVowel = ch;
        i++;
      }

      if (i >= token.length || !isThaiConsonant(token[i])) {
        i++;
        continue;
      }

      // Initial consonant (+ silent ห/อ lead + consonant cluster ร/ล/ว)
      let init = token[i];
      i++;
      if ((init === 'ห' || init === 'อ') && i < token.length && isThaiConsonant(token[i]) && 'งญนมยรลว'.includes(token[i])) {
        init = token[i];
        i++;
      }
      let cluster = '';
      if (i < token.length && (token[i] === 'ร' || token[i] === 'ล' || token[i] === 'ว')) {
        // Treat as cluster when followed by a vowel or another consonant that ends the syllable
        const nextCh = token[i + 1] || '';
        if (nextCh && (ABOVE_BELOW_VOWELS[nextCh] || FOLLOW_VOWELS[nextCh] || TONE_AND_SILENT.has(nextCh) || isThaiConsonant(nextCh))) {
          cluster = token[i] === 'ร' ? 'r' : token[i] === 'ล' ? 'l' : 'w';
          i++;
        }
      }

      let vowelSound = '';
      let hasExplicitVowel = Boolean(leadVowel);

      // Scan above/below vowels & tones
      while (i < token.length) {
        const cur = token[i];
        if (ABOVE_BELOW_VOWELS[cur]) {
          vowelSound = ABOVE_BELOW_VOWELS[cur];
          hasExplicitVowel = true;
          i++;
        } else if (TONE_AND_SILENT.has(cur)) {
          i++;
        } else {
          break;
        }
      }

      // Scan following vowels (ะ, า, ำ, อ, ว)
      let followChar = '';
      if (i < token.length && FOLLOW_VOWELS[token[i]]) {
        followChar = token[i];
        hasExplicitVowel = true;
        i++;
      } else if (
        leadVowel === 'เ' &&
        (vowelSound === 'ii' || vowelSound === 'uee') &&
        i < token.length &&
        token[i] === 'ย'
      ) {
        vowelSound = vowelSound === 'ii' ? 'ia' : 'uea';
        i++;
        if (i < token.length && token[i] === 'ะ') i++;
      } else if (
        leadVowel === 'เ' &&
        (vowelSound === 'uee' || vowelSound === 'ii') &&
        i < token.length &&
        token[i] === 'อ'
      ) {
        vowelSound = 'uea';
        i++;
      } else if (!leadVowel && vowelSound === 'a' && i < token.length && token[i] === 'ว') {
        vowelSound = 'ua';
        i++;
      }

      // Determine combined vowel sound
      let finalVowel = vowelSound;
      if (leadVowel === 'เ') {
        if (followChar === 'า') finalVowel = 'ao';
        else if (vowelSound === 'ia') finalVowel = 'ia';
        else if (vowelSound === 'uea') finalVowel = 'uea';
        else if (i < token.length && token[i] === 'อ') {
          finalVowel = 'oe';
          i++;
        } else finalVowel = vowelSound === 'a' ? 'oe' : 'e';
      } else if (leadVowel === 'แ') {
        finalVowel = 'ae';
      } else if (leadVowel === 'โ') {
        finalVowel = 'o';
      } else if (leadVowel === 'ใ' || leadVowel === 'ไ') {
        finalVowel = 'ai';
      } else if (followChar) {
        finalVowel = FOLLOW_VOWELS[followChar];
      } else if (!finalVowel && token[i] === 'อ' && (token[i + 1] === undefined || TONE_AND_SILENT.has(token[i + 1]) || isThaiConsonant(token[i + 1]))) {
        // Medial/final อ acts as /ɔː/ vowel (e.g. ร้อย -> rooi, ซ่อม -> som, ต่อ -> too)
        finalVowel = 'oo';
        hasExplicitVowel = true;
        i++;
        while (i < token.length && TONE_AND_SILENT.has(token[i])) i++;
      } else if (!finalVowel) {
        finalVowel = 'o'; // inherent Thai vowel when no written mark
      }

      // Scan optional final consonant
      let coda = '';
      if (
        i < token.length &&
        isThaiConsonant(token[i]) &&
        THAI_FINAL_MAP[token[i]] &&
        finalVowel !== 'am' &&
        finalVowel !== 'ai' &&
        finalVowel !== 'ao'
      ) {
        const nextAfterCoda = token[i + 1] || '';
        const nextIsVowelMark = Boolean(ABOVE_BELOW_VOWELS[nextAfterCoda] || FOLLOW_VOWELS[nextAfterCoda]);
        // Only consume as coda if the next char isn't starting a vowel on that consonant
        if (!nextIsVowelMark) {
          coda = THAI_FINAL_MAP[token[i]];
          i++;
          // Skip trailing silent/tone marks after coda
          while (i < token.length && TONE_AND_SILENT.has(token[i])) i++;
        }
      }

      const onset = (THAI_INITIAL_MAP[init] ?? '') + cluster;
      const syl = `${onset}${hasExplicitVowel || coda ? finalVowel : 'a'}${coda}`;
      if (syl) syllables.push(syl);
    }

    if (syllables.length > 0) {
      outTokens.push(syllables.join('-'));
    }
  }

  return outTokens.join(' ').trim();
}

interface PhoneticRule {
  pattern: RegExp;
  replacement: string;
  hint?: string;
}

const WORKSHOP_NORMALIZATION_RULES: PhoneticRule[] = [
  // Motorcycle models commonly misheard by Thai Web Speech API
  { pattern: /(?:เวฟ|เว็บ)\s*(?:110|ร้อยสิบ)\s*(?:ไอ|i|อาย)?/gi, replacement: 'Wave 110i', hint: 'รุ่นรถ: Honda Wave 110i' },
  { pattern: /(?:เวฟ|เว็บ)\s*(?:125|ร้อยยี่สิบห้า|ร้อยซาวห้า)\s*(?:ไอ|i|อาย)?/gi, replacement: 'Wave 125i', hint: 'รุ่นรถ: Honda Wave 125i' },
  { pattern: /(?:เวฟ|เว็บ)\s*(?:100|ร้อย)\b/gi, replacement: 'Wave 100', hint: 'รุ่นรถ: Honda Wave 100' },
  { pattern: /พี\s*ซี\s*เอ็?[กค][ซส์]?\s*(?:160|ร้อยหกสิบ)/gi, replacement: 'PCX 160', hint: 'รุ่นรถ: Honda PCX 160' },
  { pattern: /พี\s*ซี\s*เอ็?[กค][ซส์]?/gi, replacement: 'PCX', hint: 'รุ่นรถ: Honda PCX' },
  { pattern: /ส\s*กู๊?ป\s*ปี้(?:\s*(?:ไอ|i))?|สกุปปี้|สกูปปี้/gi, replacement: 'Scoopy i', hint: 'รุ่นรถ: Honda Scoopy i' },
  { pattern: /แกรนด์\s*ฟี\s*ลา\s*โน่?|แกนฟีลาโน่/gi, replacement: 'Grand Filano', hint: 'รุ่นรถ: Yamaha Grand Filano' },
  { pattern: /เอ็น\s*แม็?[กค][ซส์]?|เอนแมก/gi, replacement: 'NMAX', hint: 'รุ่นรถ: Yamaha NMAX' },
  { pattern: /แอ\s*ร็?[อกค][กค]?[ซส์]?|แอรอก|แอหรอก/gi, replacement: 'Aerox', hint: 'รุ่นรถ: Yamaha Aerox' },
  { pattern: /จี\s*ออ\s*โน่?|จิออโน่/gi, replacement: 'Giorgano', hint: 'รุ่นรถ: Honda Giorno+' },
  { pattern: /ซุปเปอร์\s*คัพ/gi, replacement: 'Super Cub', hint: 'รุ่นรถ: Honda Super Cub' },

  // Workshop parts & mechanical homophones
  { pattern: /คา\s*ปู|คา\s*บูล?|คา\s*บิว/gi, replacement: 'คาร์บู', hint: 'อะไหล่: คาร์บูเรเตอร์' },
  { pattern: /(ชาม|ชุด|ผ้า|แผ่น|สาย|สปริง)\s*(?:คัด|คัท|คัช|คลัช|ครัช)/gi, replacement: '$1คลัตช์', hint: 'อะไหล่: ชุดคลัตช์' },
  { pattern: /(ตั้ง|ระยะ|เช็[กค]|สเป[กค]|ขนาด)\s*วาว(?![ล์])/gi, replacement: '$1วาล์ว', hint: 'งานซ่อม: ตั้ง/เช็ควาล์ว' },
  { pattern: /ฟิว\s*เลอร์\s*เก[ดตจ]|ฟิล\s*เลอ\s*เก[ดตจ]|ฟิวเลอเกด/gi, replacement: 'ฟิลเลอร์เกจ', hint: 'เครื่องมือ: ฟิลเลอร์เกจ' },
  { pattern: /(?:หมัด|มัด)\s*เข้า\s*ต้ม|หมัดข้าวต้ม/gi, replacement: 'มัดข้าวต้ม', hint: 'ระบบไฟ: มัดข้าวต้ม/สเตเตอร์' },
  { pattern: /ปั๊?ม\s*ติ[ก๊]ก?|ป้ำติก/gi, replacement: 'ปั๊มติ๊ก', hint: 'ระบบจ่ายน้ำมัน: ปั๊มติ๊ก' },
  { pattern: /สะ\s*เตอ|สเตอ(?![ร์])/gi, replacement: 'สเตอร์', hint: 'อะไหล่: ชุดโซ่สเตอร์' },
  { pattern: /(?:ซีน|ซิล)\s*(โช๊?ค|โช้ค|แกน|ข้อเหวี่ยง|ล้อ|เครื่อง|จานไฟ)/gi, replacement: 'ซีล$1', hint: 'อะไหล่: ซีลกันน้ำมัน' },
  { pattern: /ประ\s*เก็?น|ปะเกน/gi, replacement: 'ปะเก็น', hint: 'อะไหล่: ปะเก็นเครื่อง' },
  { pattern: /จาร\s*ไฟ/gi, replacement: 'จานไฟ', hint: 'อะไหล่: จานไฟ/มาร์คจานไฟ' },
  { pattern: /นอต|น้อต|น๊อต/gi, replacement: 'น็อต', hint: 'งานขัน: ค่าแรงขันน็อต' },
  { pattern: /(?:แค้ง|แข้ง)\s*(เครื่อง|สายพาน|ซ้าย|ขวา)?/gi, replacement: 'แคร้ง$1', hint: 'ชิ้นส่วน: ห้องแคร้งเครื่อง' },
  { pattern: /เม็[ดต]\s*ตุ่ม/gi, replacement: 'เม็ดตุ้ม', hint: 'CVT: เม็ดตุ้มแรงเหวี่ยง' },
  { pattern: /ซี\s*ลวด/gi, replacement: 'ซี่ลวด', hint: 'ล้อ: ซี่ลวด' },
  { pattern: /ไฟ\s*(?:เอฟ\s*ไอ|เอ็ฟไอ|เอนจิ้น)/gi, replacement: 'ไฟ FI ', hint: 'ระบบหัวฉีด: รหัสโค้ดไฟ FI' },
  { pattern: /ฝัง\s*ระเบิด/gi, replacement: 'ผังระเบิด', hint: 'คำสั่ง: เปิดผังระเบิดอะไหล่' },
  { pattern: /วง\s*จอน\s*ไฟ/gi, replacement: 'วงจรไฟ', hint: 'คำสั่ง: เปิดผังวงจรไฟ' },
  { pattern: /(ออก|เปิด|ทำ|คิด)\s*บิว\b/gi, replacement: '$1บิล', hint: 'คำสั่ง: ออกบิล' },

  // Isan dialect phonetic bridges (preserve context cleanly)
  { pattern: /(\d+)\s*เทือ/gi, replacement: '$1 ครั้ง', hint: 'ภาษาอีสาน: จำนวนครั้ง/กระพริบ' },
  { pattern: /จังได๋|จั่งได๋/gi, replacement: 'อย่างไร', hint: 'ภาษาอีสาน' },
  { pattern: /ซ่อย/gi, replacement: 'ช่วย', hint: 'ภาษาอีสาน' },
  { pattern: /เบิ่ง/gi, replacement: 'เช็คดู', hint: 'ภาษาอีสาน' },
];

const WORKSHOP_KEYWORDS = [
  'wave', 'pcx', 'scoopy', 'click', 'filano', 'nmax', 'aerox', 'fino', 'mio', 'giorno',
  'เวฟ', 'พีซีเอ็กซ์', 'สกู๊ปปี้', 'ฟีลาโน่', 'วาล์ว', 'คลัตช์', 'คาร์บู', 'หัวฉีด', 'ไฟ',
  'แบต', 'น้ำมัน', 'สายพาน', 'เม็ดตุ้ม', 'สเตอร์', 'โซ่', 'เบรก', 'โช้ค', 'ซีล', 'ปะเก็น',
  'หัวเทียน', 'มัดข้าวต้ม', 'ปั๊มติ๊ก', 'ผัง', 'วงจร', 'บิล', 'สตาร์ท', 'กระพริบ', 'สเปก',
];

/**
 * Picks the best SpeechRecognition alternative hypothesis using motorcycle shop domain vocabulary.
 */
export function pickBestWorkshopTranscript(candidates: string[]): string {
  const cleanCandidates = candidates.map((c) => (c || '').trim()).filter(Boolean);
  if (cleanCandidates.length <= 1) return cleanCandidates[0] || '';

  let best = cleanCandidates[0];
  let bestScore = -1;

  for (const cand of cleanCandidates) {
    const lower = cand.toLowerCase();
    let score = 0;
    for (const kw of WORKSHOP_KEYWORDS) {
      if (lower.includes(kw)) score += 3;
    }
    if (/\d/.test(lower)) score += 1;
    // Prefer slightly fuller sentences without weird fragments
    score += Math.min(2, cand.length / 20);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

/**
 * Normalizes raw STT output using workshop & Isan phonetic corrections
 * and generates a silent background phonetic pinyin representation for AI.
 */
export function analyzeVoiceForAI(
  rawTranscript: string,
  mode: 'hands-free' | 'voice-call' = 'hands-free'
): VoicePhoneticContext {
  const raw = (rawTranscript || '').trim();
  let normalized = raw;
  const hints: string[] = [];

  for (const rule of WORKSHOP_NORMALIZATION_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(normalized)) {
      rule.pattern.lastIndex = 0;
      normalized = normalized.replace(rule.pattern, rule.replacement);
      if (rule.hint && !hints.includes(rule.hint)) {
        hints.push(rule.hint);
      }
    }
  }

  normalized = normalized.replace(/\s{2,}/g, ' ').trim();
  const phoneticPinyin = toThaiPhoneticPinyin(raw);

  return {
    rawTranscript: raw,
    normalizedText: normalized || raw,
    phoneticPinyin,
    detectedHints: hints.slice(0, 6),
    mode,
  };
}
