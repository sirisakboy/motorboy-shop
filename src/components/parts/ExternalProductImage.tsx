import React, { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface ExternalProductImageProps {
  src?: string | null;
  alt: string;
  className: string;
  imageClassName?: string;
  fallbackLabel?: string;
}

/** External marketplace thumbnails may reject hotlinked requests or expire; never leave a broken image box. */
export const ExternalProductImage: React.FC<ExternalProductImageProps> = ({
  src,
  alt,
  className,
  imageClassName = 'object-contain',
  fallbackLabel,
}) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    const label = fallbackLabel || (src ? 'โหลดรูปสินค้าไม่ได้' : 'ไม่มีรูปจากร้านต้นทาง');
    return (
      <div
        role="img"
        aria-label={`${alt}: ${label}`}
        className={`${className} flex flex-col items-center justify-center gap-1 overflow-hidden text-center text-slate-500`}
      >
        <ImageOff className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span className="px-1 text-[9px] font-bold leading-tight">{label}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${imageClassName}`}
    />
  );
};
