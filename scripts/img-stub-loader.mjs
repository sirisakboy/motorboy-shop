// Loader hook สำหรับรันเทสต์ UI ใน node (tsx):
// ไฟล์ภาพ/css ที่ import ในคอมโพเนนต์ไม่มีโมดูลจริงนอก Vite → stub เป็นโมดูลเปล่า
// กัน ERR_UNKNOWN_FILE_EXTENSION ตอนเรนเดอร์จริงใน scripts/mobile-ux-test.ts
const RE = /\.(jpg|jpeg|png|webp|gif|svg|css)$/i;

export async function resolve(specifier, context, next) {
  if (RE.test(specifier)) {
    const name = specifier.split('/').pop() || 'asset';
    return {
      url: `data:text/javascript,export default ${JSON.stringify(`stub:${name}`)};`,
      shortCircuit: true,
    };
  }
  return next(specifier, context);
}
