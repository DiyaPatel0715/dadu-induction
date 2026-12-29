/**
 * Generates 26 original, house-party-disco vector posters into client/public/posters/.
 * Motifs: mirrorballs, neon spirals, reflective CDs, UV graffiti strokes, lasers & grids.
 * No text is baked into artwork so all UI text sits cleanly on solid WCAG AA panels.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../public/posters');

const C = {
  navy: '#0B0A26',
  deep: '#07061B',
  violet: '#7B4DFF',
  pink: '#FF4FB8',
  cyan: '#35E6FF',
  yellow: '#FFD84D',
};

const POSTERS = [
  ['dj-neon-monsoon', C.cyan, C.violet, C.pink, 'monsoon'],
  ['the-mirrorballs', C.pink, C.cyan, C.yellow, 'mirrorball_double'],
  ['headliner-tba', C.yellow, C.pink, C.cyan, 'supernova_ball'],
  ['prism-break', C.pink, C.yellow, C.cyan, 'prism'],
  ['disco-deathmatch', C.cyan, C.pink, C.violet, 'esports_grid'],
  ['ink-and-neon', C.yellow, C.violet, C.pink, 'uv_ink'],
  ['frequency-takeover', C.violet, C.cyan, C.yellow, 'cd_waves'],
  ['shabd-ki-raat', C.yellow, C.pink, C.violet, 'poetry_rings'],
  ['odyssey', C.cyan, C.violet, C.yellow, 'laser_tunnel'],
  ['pixel-groove-jam', C.pink, C.cyan, C.violet, 'pixel_mosaic'],
  ['lost-in-translation', C.cyan, C.yellow, C.pink, 'speech_spirals'],
  ['chrome-couture', C.pink, C.yellow, C.cyan, 'runway_beams'],
  ['velvet-riot', C.pink, C.violet, C.yellow, 'stage_curtains'],
  ['raaga-after-dark', C.violet, C.yellow, C.cyan, 'raga_mandala'],
  ['basement-rave', C.cyan, C.pink, C.yellow, 'rave_vortex'],
  ['punchline-fever', C.yellow, C.pink, C.cyan, 'spotlight_mic'],
  ['flavour-fever', C.yellow, C.pink, C.violet, 'steam_swirls'],
  ['plot-twist-papers', C.cyan, C.yellow, C.violet, 'zine_collage'],
  ['green-screen-dreams', C.cyan, C.violet, C.pink, 'chroma_prism'],
  ['neon-party', C.pink, C.cyan, C.yellow, 'confetti_spiral'],
  ['the-chill-room', C.violet, C.cyan, C.yellow, 'calm_aura'],
  ['casino-rooms', C.yellow, C.pink, C.violet, 'casino_chips'],
  ['escape-room', C.violet, C.yellow, C.pink, 'keyhole_maze'],
  ['tattoo-stall', C.pink, C.cyan, C.violet, 'flash_stars'],
  ['floor-is-lava-cypher', C.pink, C.yellow, C.cyan, 'lava_spiral'],
  ['mirrorball-mindgames', C.cyan, C.yellow, C.pink, 'quiz_orb'],
];

// Deterministic pseudo-random helper for consistent reproducible art
function makeRng(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mirrorball(cx, cy, r, p1, p2, p3, rng, idPrefix) {
  const tiles = [];
  const rows = 9;
  for (let ry = -rows; ry <= rows; ry += 1) {
    const lat = (ry / rows) * (r * 0.96);
    const rowR = Math.sqrt(Math.max(0, r * r - lat * lat));
    const cols = Math.max(2, Math.round((rowR / r) * 10));
    const th = (r * 1.9) / (rows * 2 + 1);
    for (let rx = -cols; rx <= cols; rx += 1) {
      const tw = (rowR * 1.95) / (cols * 2 + 1);
      const x = cx + (rx / (cols + 0.5)) * rowR - tw / 2;
      const y = cy + lat - th / 2;
      const roll = rng();
      const fill = roll > 0.78 ? '#FFFFFF' : roll > 0.52 ? p1 : roll > 0.28 ? p2 : roll > 0.12 ? p3 : '#241E68';
      const op = (0.45 + rng() * 0.55).toFixed(2);
      tiles.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(tw * 0.86).toFixed(1)}" height="${(th * 0.84).toFixed(1)}" rx="2" fill="${fill}" fill-opacity="${op}"/>`);
    }
  }
  return `
    <clipPath id="${idPrefix}-ball"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
    <circle cx="${cx}" cy="${cy}" r="${r + 4}" fill="${p1}" fill-opacity="0.28"/>
    <g clip-path="url(#${idPrefix}-ball)">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="#17134A"/>
      ${tiles.join('')}
      <circle cx="${cx - r * 0.28}" cy="${cy - r * 0.28}" r="${r * 0.42}" fill="#FFFFFF" fill-opacity="0.18"/>
    </g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="2"/>`;
}

function reflectiveCd(cx, cy, r, p1, p2, p3, idPrefix) {
  return `
    <defs>
      <linearGradient id="${idPrefix}-cd" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${p1}"/>
        <stop offset="35%" stop-color="#FFFFFF"/>
        <stop offset="62%" stop-color="${p2}"/>
        <stop offset="100%" stop-color="${p3}"/>
      </linearGradient>
    </defs>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${idPrefix}-cd)" fill-opacity="0.92"/>
    <polygon points="${cx},${cy} ${cx - r * 0.9},${cy - r * 0.3} ${cx - r * 0.35},${cy - r * 0.95}" fill="${C.navy}" fill-opacity="0.22"/>
    <polygon points="${cx},${cy} ${cx + r * 0.9},${cy + r * 0.3} ${cx + r * 0.35},${cy + r * 0.95}" fill="#FFFFFF" fill-opacity="0.35"/>
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.68).toFixed(1)}" fill="none" stroke="${C.navy}" stroke-opacity="0.22" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.31).toFixed(1)}" fill="#1B1752" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.16).toFixed(1)}" fill="${C.navy}"/>`;
}

function spiralPath(cx, cy, maxR, turns, startAngle = 0) {
  const pts = [];
  const steps = 110;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = startAngle + t * turns * Math.PI * 2;
    const r = 10 + t * maxR;
    pts.push(`${i === 0 ? 'M' : 'L'}${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}

function sparkle(x, y, s, color) {
  return `<path d="M${x},${y - s} Q${x},${y} ${x + s},${y} Q${x},${y} ${x},${y + s} Q${x},${y} ${x - s},${y} Q${x},${y} ${x},${y - s} Z" fill="${color}"/>`;
}

function buildMotif(motif, p1, p2, p3, rng, idPrefix) {
  const cx = 320;
  const cy = 200;

  switch (motif) {
    case 'monsoon':
      return `
        ${Array.from({ length: 14 }, (_, i) => `<line x1="${i * 55 - 40}" y1="0" x2="${i * 55 - 120}" y2="400" stroke="${i % 2 ? p1 : p2}" stroke-opacity="0.28" stroke-width="${2 + (i % 3)}"/>`).join('')}
        ${reflectiveCd(320, 200, 128, p1, p2, p3, idPrefix)}
        <path d="M40,290 Q180,180 320,250 T600,190" fill="none" stroke="${p3}" stroke-width="10" stroke-linecap="round"/>
        <path d="M30,320 Q200,220 340,285 T610,225" fill="none" stroke="${p1}" stroke-width="6" stroke-linecap="round"/>
        ${sparkle(130, 95, 22, C.yellow)}${sparkle(515, 115, 18, '#FFFFFF')}`;

    case 'mirrorball_double':
      return `
        <path d="${spiralPath(320, 200, 250, 3.2, 0.3)}" fill="none" stroke="${p2}" stroke-width="5" stroke-opacity="0.55" stroke-linecap="round"/>
        <line x1="215" y1="0" x2="215" y2="95" stroke="${C.yellow}" stroke-width="4"/>
        <line x1="425" y1="0" x2="425" y2="145" stroke="${C.cyan}" stroke-width="4"/>
        ${mirrorball(215, 180, 94, p1, p2, p3, rng, `${idPrefix}a`)}
        ${mirrorball(425, 228, 76, p2, p3, p1, rng, `${idPrefix}b`)}
        ${sparkle(345, 78, 22, C.yellow)}${sparkle(95, 315, 18, p1)}`;

    case 'supernova_ball':
      return `
        ${Array.from({ length: 16 }, (_, i) => {
          const a = (i / 16) * Math.PI * 2;
          return `<line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(a) * 340).toFixed(1)}" y2="${(cy + Math.sin(a) * 260).toFixed(1)}" stroke="${i % 3 === 0 ? p1 : i % 3 === 1 ? p2 : p3}" stroke-opacity="0.45" stroke-width="${i % 2 === 0 ? 5 : 2}"/>`;
        }).join('')}
        <ellipse cx="${cx}" cy="${cy}" rx="220" ry="70" transform="rotate(-14 320 200)" fill="none" stroke="${p1}" stroke-width="8"/>
        <ellipse cx="${cx}" cy="${cy}" rx="195" ry="58" transform="rotate(14 320 200)" fill="none" stroke="${p3}" stroke-width="6"/>
        <line x1="320" y1="0" x2="320" y2="85" stroke="#FFFFFF" stroke-width="4"/>
        ${mirrorball(320, 200, 112, p1, p2, p3, rng, idPrefix)}
        ${sparkle(115, 110, 28, p1)}${sparkle(525, 105, 24, '#FFFFFF')}${sparkle(500, 305, 20, p2)}`;

    case 'prism':
      return `
        <polygon points="0,120 320,175 0,240" fill="${p3}" fill-opacity="0.28"/>
        <polygon points="320,175 640,70 640,140" fill="${p1}" fill-opacity="0.65"/>
        <polygon points="320,175 640,140 640,210" fill="${p2}" fill-opacity="0.65"/>
        <polygon points="320,175 640,210 640,290" fill="${p3}" fill-opacity="0.65"/>
        <polygon points="320,175 640,290 640,350" fill="${C.violet}" fill-opacity="0.65"/>
        <polygon points="320,68 455,308 185,308" fill="#18144E" stroke="#FFFFFF" stroke-width="6"/>
        <polygon points="320,108 420,285 220,285" fill="none" stroke="${p1}" stroke-width="4"/>
        ${sparkle(320, 195, 26, '#FFFFFF')}`;

    case 'esports_grid':
      return `
        ${Array.from({ length: 12 }, (_, i) => `<line x1="${i * 58}" y1="220" x2="${320 + (i - 5.5) * 150}" y2="400" stroke="${p1}" stroke-opacity="0.45" stroke-width="2"/>`).join('')}
        ${Array.from({ length: 6 }, (_, i) => `<line x1="0" y1="${230 + i * 32}" x2="640" y2="${230 + i * 32}" stroke="${p2}" stroke-opacity="0.45" stroke-width="2"/>`).join('')}
        <circle cx="320" cy="185" r="108" fill="none" stroke="${p1}" stroke-width="10"/>
        <circle cx="320" cy="185" r="68" fill="none" stroke="${p2}" stroke-width="8" stroke-dasharray="28 16"/>
        <polygon points="320,90 365,185 320,280 275,185" fill="${p3}" fill-opacity="0.85" stroke="#FFFFFF" stroke-width="4"/>
        <line x1="175" y1="185" x2="465" y2="185" stroke="#FFFFFF" stroke-width="4"/>
        <line x1="320" y1="60" x2="320" y2="310" stroke="#FFFFFF" stroke-width="4"/>`;

    case 'uv_ink':
      return `
        <path d="M40,260 C110,60 220,340 310,130 S480,330 600,110" fill="none" stroke="${p3}" stroke-width="18" stroke-linecap="round"/>
        <path d="M60,150 C180,320 280,50 400,250 S540,90 610,270" fill="none" stroke="${p1}" stroke-width="10" stroke-linecap="round"/>
        <path d="M180,310 L260,90 L330,270 L410,105 L485,280" fill="none" stroke="${p2}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>
        ${sparkle(140, 110, 24, C.cyan)}${sparkle(500, 310, 20, p1)}${sparkle(325, 200, 16, '#FFFFFF')}`;

    case 'cd_waves':
      return `
        ${Array.from({ length: 16 }, (_, i) => {
          const h = 36 + Math.round((Math.sin(i * 0.7) * 0.5 + 0.5) * 180);
          return `<rect x="${28 + i * 38}" y="${(200 - h / 2).toFixed(1)}" width="22" height="${h}" rx="11" fill="${i % 3 === 0 ? p1 : i % 3 === 1 ? p2 : p3}" fill-opacity="0.72"/>`;
        }).join('')}
        ${reflectiveCd(320, 200, 116, p2, p3, p1, idPrefix)}
        ${sparkle(115, 90, 22, p3)}${sparkle(525, 310, 22, C.pink)}`;

    case 'poetry_rings':
      return `
        ${[190, 150, 112, 76].map((r, i) => `<circle cx="320" cy="200" r="${r}" fill="none" stroke="${i % 2 ? p1 : p2}" stroke-width="${6 - i}" stroke-dasharray="${i === 1 ? '22 14' : 'none'}"/>`).join('')}
        <path d="M270,295 C270,190 365,155 410,75 C390,175 335,235 280,295 Z" fill="${p1}" stroke="#FFFFFF" stroke-width="3"/>
        <path d="M135,310 Q320,250 505,310" fill="none" stroke="${p3}" stroke-width="7" stroke-linecap="round"/>
        ${sparkle(205, 110, 20, C.cyan)}${sparkle(465, 220, 22, p1)}`;

    case 'laser_tunnel':
      return `
        ${[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const s = 48 + i * 44;
          return `<rect x="${320 - s}" y="${200 - s * 0.62}" width="${s * 2}" height="${s * 1.24}" rx="${18}" fill="none" stroke="${i % 3 === 0 ? p1 : i % 3 === 1 ? p2 : p3}" stroke-width="5" stroke-opacity="${(0.95 - i * 0.1).toFixed(2)}" transform="rotate(${i * 7} 320 200)"/>`;
        }).join('')}
        <circle cx="320" cy="200" r="32" fill="#FFFFFF"/>
        ${sparkle(320, 200, 62, p3)}`;

    case 'pixel_mosaic': {
      const cells = [];
      for (let gx = 0; gx < 10; gx += 1) {
        for (let gy = 0; gy < 6; gy += 1) {
          const dist = Math.hypot(gx - 4.5, gy - 2.5);
          if (dist > 4.2 && rng() < 0.55) continue;
          const roll = rng();
          const col = roll > 0.72 ? p1 : roll > 0.44 ? p2 : roll > 0.2 ? p3 : '#241F66';
          cells.push(`<rect x="${70 + gx * 50}" y="${50 + gy * 50}" width="42" height="42" rx="8" fill="${col}" fill-opacity="${(0.5 + rng() * 0.5).toFixed(2)}"/>`);
        }
      }
      return `${cells.join('')}${sparkle(320, 200, 42, '#FFFFFF')}`;
    }

    case 'speech_spirals':
      return `
        <path d="${spiralPath(210, 185, 130, 2.8, 0)}" fill="none" stroke="${p1}" stroke-width="10" stroke-linecap="round"/>
        <path d="${spiralPath(430, 215, 130, 2.8, Math.PI)}" fill="none" stroke="${p3}" stroke-width="10" stroke-linecap="round"/>
        <rect x="245" y="135" width="150" height="105" rx="28" fill="${p2}" stroke="#FFFFFF" stroke-width="4"/>
        <polygon points="295,235 320,278 345,235" fill="${p2}"/>
        <circle cx="290" cy="188" r="10" fill="${C.navy}"/>
        <circle cx="320" cy="188" r="10" fill="${C.navy}"/>
        <circle cx="350" cy="188" r="10" fill="${C.navy}"/>`;

    case 'runway_beams':
      return `
        <polygon points="100,0 260,400 380,400 540,0" fill="${p1}" fill-opacity="0.22"/>
        <polygon points="220,0 285,400 355,400 420,0" fill="${p2}" fill-opacity="0.34"/>
        <polygon points="255,400 320,115 385,400" fill="#FFFFFF" fill-opacity="0.18"/>
        <polygon points="320,62 395,200 320,338 245,200" fill="${p1}" stroke="#FFFFFF" stroke-width="5"/>
        <polygon points="320,108 368,200 320,292 272,200" fill="${p3}"/>
        ${sparkle(170, 120, 24, C.yellow)}${sparkle(470, 135, 24, C.cyan)}${sparkle(320, 200, 34, '#FFFFFF')}`;

    case 'stage_curtains':
      return `
        <path d="M0,0 L165,0 Q130,190 215,400 L0,400 Z" fill="${p1}" fill-opacity="0.82"/>
        <path d="M640,0 L475,0 Q510,190 425,400 L640,400 Z" fill="${p1}" fill-opacity="0.82"/>
        <path d="M0,0 Q320,115 640,0 L640,55 Q320,165 0,55 Z" fill="${p2}"/>
        <circle cx="320" cy="230" r="95" fill="${p3}" fill-opacity="0.85" stroke="#FFFFFF" stroke-width="5"/>
        ${mirrorball(320, 230, 58, '#FFFFFF', p3, p1, rng, idPrefix)}`;

    case 'raga_mandala':
      return `
        ${Array.from({ length: 12 }, (_, i) => {
          const a = i * 30;
          return `<ellipse cx="320" cy="115" rx="22" ry="70" fill="${i % 2 ? p1 : p2}" fill-opacity="0.72" transform="rotate(${a} 320 200)"/>`;
        }).join('')}
        <circle cx="320" cy="200" r="76" fill="${C.navy}" stroke="${p2}" stroke-width="8"/>
        <circle cx="320" cy="200" r="46" fill="${p3}"/>
        ${sparkle(320, 200, 34, '#FFFFFF')}`;

    case 'rave_vortex':
      return `
        ${Array.from({ length: 8 }, (_, i) => `<path d="${spiralPath(320, 200, 265, 2.2, (i * Math.PI) / 4)}" fill="none" stroke="${i % 3 === 0 ? p1 : i % 3 === 1 ? p2 : p3}" stroke-width="${6 + (i % 2) * 3}" stroke-linecap="round"/>`).join('')}
        <circle cx="320" cy="200" r="46" fill="#FFFFFF"/>
        <circle cx="320" cy="200" r="24" fill="${p2}"/>`;

    case 'spotlight_mic':
      return `
        <polygon points="320,0 140,400 500,400" fill="${p1}" fill-opacity="0.28"/>
        <rect x="278" y="95" width="84" height="130" rx="42" fill="${p1}" stroke="#FFFFFF" stroke-width="5"/>
        <path d="M250,185 C250,265 390,265 390,185" fill="none" stroke="${p3}" stroke-width="10" stroke-linecap="round"/>
        <line x1="320" y1="248" x2="320" y2="338" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/>
        <line x1="255" y1="338" x2="385" y2="338" stroke="${p2}" stroke-width="12" stroke-linecap="round"/>
        ${sparkle(165, 115, 26, p2)}${sparkle(480, 145, 22, p3)}`;

    case 'steam_swirls':
      return `
        <path d="M230,220 Q200,150 245,105 T230,45" fill="none" stroke="${p3}" stroke-width="10" stroke-linecap="round"/>
        <path d="M320,210 Q290,135 335,85 T320,30" fill="none" stroke="${p2}" stroke-width="10" stroke-linecap="round"/>
        <path d="M410,220 Q380,150 425,105 T410,45" fill="none" stroke="${p1}" stroke-width="10" stroke-linecap="round"/>
        <ellipse cx="320" cy="252" rx="160" ry="38" fill="${p1}" stroke="#FFFFFF" stroke-width="4"/>
        <path d="M160,252 C160,348 480,348 480,252 Z" fill="${p2}" stroke="#FFFFFF" stroke-width="4"/>
        ${sparkle(120, 185, 20, C.cyan)}${sparkle(520, 175, 22, p1)}`;

    case 'zine_collage':
      return `
        <rect x="115" y="70" width="220" height="260" rx="14" transform="rotate(-9 225 200)" fill="${p1}" stroke="#FFFFFF" stroke-width="4"/>
        <rect x="265" y="65" width="235" height="265" rx="14" transform="rotate(7 382 197)" fill="${p3}" stroke="#FFFFFF" stroke-width="4"/>
        <rect x="200" y="95" width="240" height="210" rx="12" fill="${C.navy}" stroke="${p2}" stroke-width="6"/>
        <line x1="230" y1="145" x2="410" y2="145" stroke="${p2}" stroke-width="12" stroke-linecap="round"/>
        <line x1="230" y1="185" x2="380" y2="185" stroke="${p1}" stroke-width="10" stroke-linecap="round"/>
        <line x1="230" y1="225" x2="395" y2="225" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/>
        <line x1="230" y1="265" x2="335" y2="265" stroke="${C.pink}" stroke-width="10" stroke-linecap="round"/>`;

    case 'chroma_prism':
      return `
        <rect x="105" y="70" width="240" height="190" rx="22" fill="${C.cyan}" fill-opacity="0.72" stroke="#FFFFFF" stroke-width="4"/>
        <rect x="210" y="115" width="240" height="190" rx="22" fill="${p2}" fill-opacity="0.78" stroke="#FFFFFF" stroke-width="4"/>
        <rect x="295" y="150" width="240" height="185" rx="22" fill="${p3}" fill-opacity="0.82" stroke="#FFFFFF" stroke-width="4"/>
        <polygon points="300,195 365,240 300,285" fill="#FFFFFF"/>
        ${sparkle(145, 110, 22, C.yellow)}`;

    case 'confetti_spiral':
      return `
        <path d="${spiralPath(320, 200, 250, 3.6, 0)}" fill="none" stroke="${p1}" stroke-width="9" stroke-linecap="round"/>
        <path d="${spiralPath(320, 200, 235, 3.2, Math.PI)}" fill="none" stroke="${p2}" stroke-width="7" stroke-linecap="round"/>
        ${Array.from({ length: 28 }, (_, i) => {
          const x = 50 + rng() * 540;
          const y = 30 + rng() * 340;
          const col = i % 3 === 0 ? p1 : i % 3 === 1 ? p2 : p3;
          return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(5 + rng() * 10).toFixed(1)}" fill="${col}"/>`;
        }).join('')}
        ${sparkle(320, 200, 48, '#FFFFFF')}`;

    case 'calm_aura':
      return `
        <circle cx="320" cy="200" r="165" fill="${p1}" fill-opacity="0.28"/>
        <circle cx="320" cy="200" r="122" fill="${p2}" fill-opacity="0.34"/>
        <circle cx="320" cy="200" r="80" fill="${p3}" fill-opacity="0.45"/>
        <circle cx="320" cy="200" r="44" fill="#FFFFFF" fill-opacity="0.88"/>
        ${[145, 102].map((r, i) => `<circle cx="320" cy="200" r="${r}" fill="none" stroke="${i === 0 ? p2 : '#FFFFFF'}" stroke-width="3" stroke-opacity="0.6"/>`).join('')}
        ${sparkle(160, 120, 18, p3)}${sparkle(485, 275, 18, p2)}`;

    case 'casino_chips':
      return `
        ${[
          [205, 215, 92, p2],
          [435, 205, 92, p3],
          [320, 185, 104, p1],
        ].map(([x, y, r, col]) => `
          <circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="#FFFFFF" stroke-width="6"/>
          <circle cx="${x}" cy="${y}" r="${r - 18}" fill="none" stroke="${C.navy}" stroke-width="14" stroke-dasharray="18 18"/>
          <circle cx="${x}" cy="${y}" r="${r - 36}" fill="${C.navy}" stroke="#FFFFFF" stroke-width="3"/>`).join('')}
        <polygon points="320,145 352,185 320,225 288,185" fill="${p1}"/>`;

    case 'keyhole_maze':
      return `
        ${[185, 145, 105].map((r, i) => `<circle cx="320" cy="200" r="${r}" fill="none" stroke="${i % 2 ? p2 : p1}" stroke-width="10" stroke-dasharray="${40 + i * 25} 22" transform="rotate(${i * 38} 320 200)"/>`).join('')}
        <circle cx="320" cy="175" r="46" fill="${p2}"/>
        <polygon points="295,205 345,205 365,315 275,315" fill="${p2}"/>
        ${sparkle(320, 175, 20, C.navy)}`;

    case 'flash_stars':
      return `
        <polygon points="345,45 215,215 315,215 285,355 435,170 330,170" fill="${p2}" stroke="#FFFFFF" stroke-width="6" stroke-linejoin="round"/>
        ${sparkle(145, 120, 34, p1)}${sparkle(495, 125, 28, C.yellow)}${sparkle(485, 295, 32, p1)}${sparkle(165, 305, 22, C.yellow)}`;

    case 'lava_spiral':
      return `
        <path d="${spiralPath(320, 200, 255, 4.0, 0)}" fill="none" stroke="${p1}" stroke-width="14" stroke-linecap="round"/>
        <path d="${spiralPath(320, 200, 235, 3.6, 1.2)}" fill="none" stroke="${p2}" stroke-width="9" stroke-linecap="round"/>
        <path d="${spiralPath(320, 200, 215, 3.2, 2.4)}" fill="none" stroke="${p3}" stroke-width="5" stroke-linecap="round"/>
        ${sparkle(320, 200, 44, '#FFFFFF')}`;

    case 'quiz_orb':
    default:
      return `
        ${mirrorball(320, 200, 102, p1, p2, p3, rng, idPrefix)}
        <path d="M275,148 C275,105 365,105 365,152 C365,190 320,192 320,228" fill="none" stroke="${C.navy}" stroke-width="26" stroke-linecap="round"/>
        <path d="M275,148 C275,105 365,105 365,152 C365,190 320,192 320,228" fill="none" stroke="${p2}" stroke-width="14" stroke-linecap="round"/>
        <circle cx="320" cy="264" r="14" fill="${p2}" stroke="${C.navy}" stroke-width="5"/>`;
  }
}

async function generate() {
  await fs.mkdir(outDir, { recursive: true });
  for (const [slug, p1, p2, p3, motif] of POSTERS) {
    const rng = makeRng(slug);
    const idPrefix = slug.replace(/[^a-z0-9]/gi, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" role="img" aria-label="${slug.replace(/-/g, ' ')} artwork">
  <defs>
    <radialGradient id="${idPrefix}-bg" cx="50%" cy="48%" r="65%">
      <stop offset="0%" stop-color="${p1}" stop-opacity="0.34"/>
      <stop offset="58%" stop-color="#17134A" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="${C.deep}"/>
    </radialGradient>
    <pattern id="${idPrefix}-grid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#FFFFFF" stroke-opacity="0.055" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="640" height="400" fill="${C.navy}"/>
  <rect width="640" height="400" fill="url(#${idPrefix}-bg)"/>
  <rect width="640" height="400" fill="url(#${idPrefix}-grid)"/>
  ${buildMotif(motif, p1, p2, p3, rng, idPrefix)}
</svg>
`;
    await fs.writeFile(path.join(outDir, `${slug}.svg`), svg, 'utf8');
  }
  console.log(`[posters] generated ${POSTERS.length} original posters in ${outDir}`);
}

generate().catch((err) => {
  console.error('[posters] failed:', err);
  process.exitCode = 1;
});
