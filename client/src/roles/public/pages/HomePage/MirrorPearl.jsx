import { useState } from 'react';
import './MirrorPearl.css';

const DISCO_COLORS = ['#35E6FF', '#FF4FB8', '#FFD84D', '#7B4DFF', '#FFFFFF'];

// 5x7 crisp pixel/mirror-tile bitmaps for P, E, A, R, L
const GLYPHS = {
  P: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10000',
    '10000',
    '10000',
  ],
  E: [
    '11111',
    '10000',
    '10000',
    '11110',
    '10000',
    '10000',
    '11111',
  ],
  A: [
    '01110',
    '10001',
    '10001',
    '11111',
    '10001',
    '10001',
    '10001',
  ],
  R: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10100',
    '10010',
    '10001',
  ],
  L: [
    '10000',
    '10000',
    '10000',
    '10000',
    '10000',
    '10000',
    '11111',
  ],
};

const LETTERS = ['P', 'E', 'A', 'R', 'L'];

/**
 * Interactive "PEARL" mirror-tile wordmark:
 * - Light sheen tracks parent CSS vars (--lx, --ly) from mouse move or touch drag.
 * - Tapping/clicking any letter bounces it and cycles its disco colour.
 */
export function MirrorPearl() {
  const [colorIdx, setColorIdx] = useState([0, 1, 2, 3, 0]);
  const [bouncing, setBouncing] = useState([false, false, false, false, false]);

  function handleTap(i) {
    setColorIdx((prev) => prev.map((c, idx) => (idx === i ? (c + 1) % DISCO_COLORS.length : c)));
    setBouncing((prev) => prev.map((b, idx) => (idx === i ? false : b)));
    window.requestAnimationFrame(() => {
      setBouncing((prev) => prev.map((b, idx) => (idx === i ? true : b)));
    });
    window.setTimeout(() => {
      setBouncing((prev) => prev.map((b, idx) => (idx === i ? false : b)));
    }, 440);
  }

  return (
    <h1 className="mirror-pearl" aria-label="PEARL">
      {LETTERS.map((ch, idx) => {
        const baseColor = DISCO_COLORS[colorIdx[idx]];
        const rows = GLYPHS[ch];
        return (
          <button
            key={`${ch}-${idx}`}
            type="button"
            className={`mirror-letter ${bouncing[idx] ? 'is-bouncing' : ''}`}
            style={{ '--letter-color': baseColor }}
            onClick={() => handleTap(idx)}
            aria-label={`Letter ${ch} — tap to bounce and change colour`}
          >
            <svg
              viewBox="0 0 100 140"
              className="mirror-letter-svg"
              aria-hidden="true"
            >
              {rows.map((row, ry) =>
                row.split('').map((cell, rx) => {
                  if (cell !== '1') return null;
                  const shade = (rx + ry) % 3 === 0 ? 1 : (rx + ry) % 3 === 1 ? 0.84 : 0.72;
                  return (
                    <g key={`${rx}-${ry}`}>
                      <rect
                        x={rx * 20 + 2}
                        y={ry * 20 + 2}
                        width="16"
                        height="16"
                        rx="3"
                        className="mirror-tile-base"
                        style={{ fillOpacity: shade }}
                      />
                      <rect
                        x={rx * 20 + 2}
                        y={ry * 20 + 2}
                        width="16"
                        height="7"
                        rx="2"
                        className="mirror-tile-facet"
                      />
                    </g>
                  );
                })
              )}
            </svg>
            <span className="mirror-letter-sheen" aria-hidden="true" />
          </button>
        );
      })}
    </h1>
  );
}
