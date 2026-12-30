import { useId } from 'react';

/** Original inline disco motifs (mirrorball, reflective CD, neon spiral). */

export function MirrorballIcon({ size = 160, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const clipId = `mirrorball-clip-${uid}`;
  const tiles = [];
  const rows = 7;
  const r = 68;
  for (let ry = -rows; ry <= rows; ry += 1) {
    const lat = (ry / rows) * (r * 0.94);
    const rowR = Math.sqrt(Math.max(0, r * r - lat * lat));
    const cols = Math.max(2, Math.round((rowR / r) * 8));
    const th = (r * 1.9) / (rows * 2 + 1);
    for (let rx = -cols; rx <= cols; rx += 1) {
      const tw = (rowR * 1.92) / (cols * 2 + 1);
      const x = 80 + (rx / (cols + 0.4)) * rowR - tw / 2;
      const y = 100 + lat - th / 2;
      const idx = Math.abs(rx * 7 + ry * 13);
      const fill =
        idx % 5 === 0
          ? '#FFFFFF'
          : idx % 4 === 0
            ? '#35E6FF'
            : idx % 3 === 0
              ? '#FF4FB8'
              : idx % 2 === 0
                ? '#FFD84D'
                : '#7B4DFF';
      tiles.push(
        <rect
          key={`${rx}-${ry}`}
          x={x.toFixed(1)}
          y={y.toFixed(1)}
          width={(tw * 0.84).toFixed(1)}
          height={(th * 0.82).toFixed(1)}
          rx="2"
          fill={fill}
          fillOpacity={idx % 5 === 0 ? '0.96' : '0.78'}
        />
      );
    }
  }
  return (
    <svg
      width={size}
      height={size * 1.15}
      viewBox="0 0 160 184"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="80" cy="100" r="68" />
        </clipPath>
      </defs>
      <line x1="80" y1="0" x2="80" y2="34" stroke="#FFD84D" strokeWidth="4" />
      <circle cx="80" cy="100" r="73" fill="#7B4DFF" fillOpacity="0.28" />
      <g clipPath={`url(#${clipId})`}>
        <circle cx="80" cy="100" r="68" fill="#17134A" />
        {tiles}
        <circle cx="60" cy="78" r="28" fill="#FFFFFF" fillOpacity="0.22" />
      </g>
      <circle cx="80" cy="100" r="68" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="2.5" />
    </svg>
  );
}

export function ReflectiveCd({ size = 110, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `cd-sheen-${uid}`;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#35E6FF" />
          <stop offset="32%" stopColor="#FFFFFF" />
          <stop offset="65%" stopColor="#FF4FB8" />
          <stop offset="100%" stopColor="#FFD84D" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="54" fill={`url(#${gradId})`} fillOpacity="0.9" />
      <polygon points="60,60 12,38 38,10" fill="#0B0A26" fillOpacity="0.22" />
      <polygon points="60,60 108,82 82,110" fill="#FFFFFF" fillOpacity="0.34" />
      <circle cx="60" cy="60" r="18" fill="#19154E" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="2" />
      <circle cx="60" cy="60" r="9" fill="#0B0A26" />
    </svg>
  );
}

export function NeonSpiral({ size = 140, color = '#FF4FB8', className = '' }) {
  const pts = [];
  for (let i = 0; i <= 90; i += 1) {
    const t = i / 90;
    const angle = t * Math.PI * 6;
    const r = 6 + t * 54;
    pts.push(`${i === 0 ? 'M' : 'L'}${(64 + Math.cos(angle) * r).toFixed(1)},${(64 + Math.sin(angle) * r).toFixed(1)}`);
  }
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" className={className} aria-hidden="true">
      <path d={pts.join(' ')} fill="none" stroke={color} strokeWidth="5.5" strokeLinecap="round" strokeOpacity="0.88" />
    </svg>
  );
}
