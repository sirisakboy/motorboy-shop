import React from 'react';
import { personaForMeta, type AiPoseKey } from '../../lib/aiTierPersona';
// URL รูปท่ามาจากแหล่งเดียว (src/lib/aiPoseAssets.ts) — ตัวแคชล่วงหน้าตอนออนไลน์ใช้อ้างไฟล์ชุดเดียวกัน
import { AI_POSE_URLS } from '../../lib/aiPoseAssets';
import './aiSourceBadge.css';

/**
 * ป้าย "ใครกำลังตอบอยู่นะ" — มาสคอตสลับท่าอัตโนมัติตาม meta ของคำตอบ
 * เห็นท่าปุ๊บรวมรู้ทันทีว่า AI ชั้นไหนทำงานอยู่ และดาวบอกลำดับชั้น (★ เต็ม = ดีที่สุด)
 * ตอนยังไม่รู้ (กำลังสตรีม) จะแสดงวงแหวนสอบถาม + จุดวิ่ง แล้ว "pop" เป็นท่าจริงตอน meta มา
 */

const POSE_IMG: Record<AiPoseKey, string> = AI_POSE_URLS;

const POSE_ALT: Record<AiPoseKey, string> = {
  gemini: 'มาสคอต wink ยกนิ้วโป้ง — Gemini สายหลัก',
  workers: 'มาสคอตก้มหน้าลุยงานถือเครื่องมือ — Workers AI สำรอง 1',
  public: 'มาสคอตหาว — AI สาธารณะสำรอง 2',
  offline: 'มาสคอตกอดอกเขิน — Local-0.1 ออฟไลน์ภาษาอีสาน',
  'offline-media': 'มาสคอตงอนกอดอก — ออฟไลน์มองรูปที่แนบมาไม่ได้',
};

export interface AiSourceBadgeProps {
  source?: string;
  model?: string;
  /** ชื่อแผนกภาษาไทยสั้น ๆ ที่รับงานนี้ (จาก meta.departmentName) — โชว์ให้ช่างรู้ว่างานไหนใครดูแล */
  department?: string;
  mediaAnalyzed?: boolean | null;
  notice?: string;
  /** กำลังสตรีมและยังไม่รู้ชั้นผู้ตอบ → แสดงสถานะสอบถามแทนท่า */
  probing?: boolean;
}

export const AiSourceBadge: React.FC<AiSourceBadgeProps> = ({
  source,
  model,
  department,
  mediaAnalyzed,
  notice,
  probing,
}) => {
  // กำลังสตรีมและยังไม่รู้ชั้นผู้ตอบ → สถานะสอบถาม (วงแหวนหมุน + จุดวิ่ง)
  if (probing) {
    return (
      <span className="ai-src-badge ai-src-probe" title="กำลังระบุว่า AI ชั้นไหนตอบข้อความนี้">
        <span className="ai-src-pose-wrap" aria-hidden="true" />
        <span className="ai-src-text">
          <span className="ai-src-name">
            กำลังระบุตัว AI<span className="ai-src-dots" />
          </span>
          <span className="ai-src-rank">สตรีมอยู่ · รู้ตัวผู้ตอบเมื่อไหร่จะสลับท่าให้</span>
        </span>
      </span>
    );
  }

  // คำตอบที่จบแล้วแต่ไม่มี meta บอกที่มา (เช่นข้อความเก่า/รันไทม์ที่ไม่ส่ง meta)
  // ต้องไม่ค้างสถานะ "กำลังสอบถาม" ตลอดไป และต้องไม่เดาว่าเป็นชั้นดีที่สุด
  if (!source) {
    return (
      <span
        className="ai-src-badge tone-unknown"
        title="คำตอบนี้ไม่ได้แนบข้อมูลที่มา (meta) — ระบบไม่เดาว่าเป็น AI ชั้นไหน"
      >
        <span className="ai-src-pose-wrap ai-src-pose-none" aria-hidden="true">?</span>
        <span className="ai-src-text">
          <span className="ai-src-name">ไม่ระบุชั้น AI</span>
          <span className="ai-src-rank">คำตอบนี้ไม่มี meta บอกที่มา</span>
        </span>
      </span>
    );
  }

  const persona = personaForMeta({ source, mediaAnalyzed });
  const stars = '★'.repeat(persona.rank) + '☆'.repeat(4 - persona.rank);

  const badge = (
    <span className={`ai-src-badge tone-${persona.tone}`} title={notice || persona.note}>
      <span className="ai-src-pose-wrap">
        {/* key = poseKey: เปลี่ยนท่า = node ใหม่ = แอนิเมชัน pop เล่นใหม่ทุกครั้ง */}
        <img key={persona.poseKey} className="ai-src-pose" src={POSE_IMG[persona.poseKey]} alt={POSE_ALT[persona.poseKey]} />
      </span>
      <span className="ai-src-text">
        <span className="ai-src-name">{persona.label}</span>
        <span className="ai-src-rank" aria-label={`ชั้นคุณภาพที่ ${persona.rank} จาก 4`}>
          {stars} · {persona.rankLabel}
        </span>
        {department ? (
          <span className="ai-src-dept" title="แผนก AI ที่รับงานนี้ — แต่ละแผนกใช้ AI คนละชุดกัน (ดู docs/AI_DEPARTMENTS.md)">
            แผนก{department}
          </span>
        ) : null}
        {model ? <span className="ai-src-model">โมเดล: {model}</span> : null}
      </span>
    </span>
  );
  const isLocalSource = source === 'offline_isan' || source === 'offline_fallback';
  const fallbackReason = isLocalSource ? notice?.trim() : '';

  if (fallbackReason) {
    return (
      <span className="ai-src-stack ai-src-stack-fallback" data-testid="ai-fallback-source">
        {badge}
        <span className="ai-src-fallback-reason" role="note" aria-live="polite">
          <span className="ai-src-fallback-label">เหตุผลที่ใช้ Local-0.1:</span> {fallbackReason}
        </span>
      </span>
    );
  }

  return badge;
};
