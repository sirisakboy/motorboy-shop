import React from 'react';
import { personaForMeta, type AiPoseKey } from '../../lib/aiTierPersona';
import poseGemini from '../../assets/images/ai-poses/pose-gemini.webp';
import poseWorkers from '../../assets/images/ai-poses/pose-workers.webp';
import posePublic from '../../assets/images/ai-poses/pose-public.webp';
import poseOffline from '../../assets/images/ai-poses/pose-offline.webp';
import poseOfflineMedia from '../../assets/images/ai-poses/pose-offline-media.webp';
import './aiSourceBadge.css';

/**
 * ป้าย "ใครกำลังตอบอยู่นะ" — มาสคอตสลับท่าอัตโนมัติตาม meta ของคำตอบ
 * เห็นท่าปุ๊บรวมรู้ทันทีว่า AI ชั้นไหนทำงานอยู่ และดาวบอกลำดับชั้น (★ เต็ม = ดีที่สุด)
 * ตอนยังไม่รู้ (กำลังสตรีม) จะแสดงวงแหวนสอบถาม + จุดวิ่ง แล้ว "pop" เป็นท่าจริงตอน meta มา
 */

const POSE_IMG: Record<AiPoseKey, string> = {
  gemini: poseGemini,
  workers: poseWorkers,
  public: posePublic,
  offline: poseOffline,
  'offline-media': poseOfflineMedia,
};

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
  mediaAnalyzed?: boolean | null;
  notice?: string;
  /** กำลังสตรีมและยังไม่รู้ชั้นผู้ตอบ → แสดงสถานะสอบถามแทนท่า */
  probing?: boolean;
}

export const AiSourceBadge: React.FC<AiSourceBadgeProps> = ({
  source,
  model,
  mediaAnalyzed,
  notice,
  probing,
}) => {
  if (probing || !source) {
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

  const persona = personaForMeta({ source, mediaAnalyzed });
  const stars = '★'.repeat(persona.rank) + '☆'.repeat(4 - persona.rank);

  return (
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
        {model ? <span className="ai-src-model">โมเดล: {model}</span> : null}
      </span>
    </span>
  );
};
