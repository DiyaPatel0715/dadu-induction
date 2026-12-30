import { useEffect, useState } from 'react';
import { useTabVisible } from '../../../../shared/hooks/useTabVisible.js';
import './FestCountdown.css';

function computeParts(day1Date, day3Date) {
  if (!day1Date) return null;
  // Parse plain YYYY-MM-DD as explicit IST (+05:30) fest opening (10:00) & closing (24:00)
  const startMs = new Date(`${day1Date}T10:00:00+05:30`).getTime();
  const endMs = day3Date ? new Date(`${day3Date}T23:59:59+05:30`).getTime() : startMs + 3 * 86400_000;
  const now = Date.now();

  if (now >= endMs) return { mode: 'ended' };
  if (now >= startMs) return { mode: 'live' };

  const totalSec = Math.floor((startMs - now) / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return { mode: 'counting', days, hours, mins, secs };
}

/** Live countdown to the DB-configured fest start date; pauses timer when tab is hidden. */
export function FestCountdown({ fest }) {
  const tabVisible = useTabVisible();
  const [parts, setParts] = useState(() => computeParts(fest?.day1_date, fest?.day3_date));

  useEffect(() => {
    setParts(computeParts(fest?.day1_date, fest?.day3_date));
    if (!tabVisible || !fest?.day1_date) return undefined;
    const id = window.setInterval(() => {
      setParts(computeParts(fest.day1_date, fest.day3_date));
    }, 1000);
    return () => window.clearInterval(id);
  }, [fest?.day1_date, fest?.day3_date, tabVisible]);

  if (!parts) return null;

  if (parts.mode === 'live') {
    return (
      <div className="countdown-status" aria-live="polite">
        <span className="pearl-chip pearl-chip-pink">PEARL is live right now</span>
      </div>
    );
  }
  if (parts.mode === 'ended') {
    return (
      <div className="countdown-status">
        <span className="pearl-chip pearl-chip-cyan">Thanks for dancing at PEARL 2027</span>
      </div>
    );
  }

  const cells = [
    ['Days', parts.days],
    ['Hrs', parts.hours],
    ['Min', parts.mins],
    ['Sec', parts.secs],
  ];

  return (
    <div className="countdown-row" role="timer" aria-label="Countdown to PEARL opening">
      {cells.map(([label, val]) => (
        <div key={label} className="countdown-box">
          <span className="countdown-num">{String(val).padStart(2, '0')}</span>
          <span className="countdown-label">{label}</span>
        </div>
      ))}
    </div>
  );
}
