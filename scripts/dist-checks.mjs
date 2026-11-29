#!/usr/bin/env node
/**
 * ตรรกะตรวจ "ความสดของ dist/" — แยกออกมาเป็นโมดูลเล็ก ๆ เพื่อให้ scripts/cf-functions-test.ts
 * import ไปเทสต์ได้ (check-cf-deploy.mjs มี side effect ตอนโหลดและ process.exit จึง import ตรงไม่ได้)
 *
 * ที่มา: เจอจริงบนเครื่องเจ้าของร้าน — pull โค้ดใหม่แล้วแต่รัน `npm run cf:deploy` โดยไม่ได้ build ใหม่
 * จึงอัปโหลด dist เก่าขึ้นทับ production ที่ CI เพิ่ง deploy ไว้ (เว็บถอยหลังกลับไปเวอร์ชันที่ฟอนต์ไทยพัง)
 * สองฟังก์ชันนี้ทำให้ด่านตรวจจับเคสนั้นได้ก่อนอัปโหลด
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * เทียบเวลาแก้ไข: ไฟล์แหล่ง (index.html/package.json/src/public/functions) ตัวที่ใหม่กว่า dist/index.html
 * ใช้ดักเคส "pull โค้ดใหม่แล้ว deploy โดยไม่ build" ซึ่งจะทำให้เว็บจริงถอยกลับไปเวอร์ชันเก่า
 */
export function staleSources(root = process.cwd()) {
  const distIndex = join(root, 'dist', 'index.html');
  if (!existsSync(distIndex)) return [];
  const builtAt = statSync(distIndex).mtimeMs;
  const newer = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const fp = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
        walk(fp);
      } else if (e.name.endsWith('.map')) {
        continue;
      } else {
        try {
          if (statSync(fp).mtimeMs > builtAt + 1000) newer.push(fp.slice(root.length + 1));
        } catch {
          /* ข้ามไฟล์ที่อ่านไม่ได้ */
        }
      }
    }
  };
  for (const rel of ['index.html', 'package.json', 'src', 'public', 'functions']) {
    const fp = join(root, rel);
    if (!existsSync(fp)) continue;
    if (statSync(fp).isDirectory()) walk(fp);
    else if (statSync(fp).mtimeMs > builtAt + 1000) newer.push(rel);
  }
  return newer.sort();
}


/** รายการไฟล์ฟอนต์ในโฟลเดอร์ assets ของ dist (ชื่อ + ขนาด) */
export function listFontFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(woff2?|ttf|otf)$/.test(e.name))
    .map((e) => {
      const fp = join(dir, e.name);
      let size = 0;
      try {
        size = readFileSync(fp).length;
      } catch {
        /* ข้าม */
      }
      return { name: e.name, size };
    });
}
