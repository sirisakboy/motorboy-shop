// เปิดใช้ img-stub-loader ก่อนโมดูลเทสต์จะถูก import (กันไฟล์ภาพทำ node ล้ม)
import { register } from 'node:module';
register('./img-stub-loader.mjs', import.meta.url);
