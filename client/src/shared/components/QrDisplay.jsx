import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { formatRupees } from '../utils/time.js';
import './QrDisplay.css';

/**
 * Displays a scannable payment QR image with a white quiet zone,
 * optional expiration countdown, and a copyable fallback code.
 */
export function QrDisplay({ qr, onNewCode, amountLabel = 'Approved up to' }) {
  const [dataUrl, setDataUrl] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(qr?.ttlSeconds || 60);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!qr?.token) return undefined;
    let active = true;
    QRCode.toDataURL(qr.token, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 260,
      color: { dark: '#0B0A26', light: '#FFFFFF' },
    }).then((url) => {
      if (active) setDataUrl(url);
    });

    if (!qr.expiresAt) return () => { active = false; };

    const expMs = new Date(qr.expiresAt).getTime();
    function tick() {
      const rem = Math.max(0, Math.ceil((expMs - Date.now()) / 1000));
      setSecondsLeft(rem);
    }
    tick();
    const id = window.setInterval(tick, 500);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [qr]);

  if (!qr) return null;

  const expires = Boolean(qr.expiresAt);
  const expired = expires && secondsLeft <= 0;
  const pct = Math.min(100, Math.max(0, (secondsLeft / (qr.ttlSeconds || 60)) * 100));

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(qr.token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`qr-card ${expired ? 'is-expired' : ''}`}>
      <div className="qr-header">
        <span className="pearl-chip pearl-chip-yellow">
          {amountLabel} {formatRupees(qr.maxAmountPaise)}
        </span>
        {expires && (
          <span className={`pearl-chip ${expired ? 'pearl-chip-pink' : 'pearl-chip-cyan'}`}>
            {expired ? 'Expired' : `${secondsLeft}s left`}
          </span>
        )}
      </div>

      <div className="qr-frame">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="Single-use payment QR code"
            className="qr-img"
            width={220}
            height={220}
          />
        ) : (
          <div className="qr-loading">Generating code…</div>
        )}
        {expired && (
          <div className="qr-expired-overlay">
            <span>Expired</span>
          </div>
        )}
      </div>

      {expires && (
        <div className="qr-bar-track" aria-hidden="true">
          <div
            className={`qr-bar-fill ${secondsLeft <= 15 ? 'is-low' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      <p className="dash-meta qr-note">
        {expires ? 'This code works once and expires automatically.' : 'The attendee reviews the bill before paying.'}
      </p>

      {!expires && (
        <input className="pearl-input" aria-label="Bill code to copy" readOnly value={qr.token}
          onFocus={(event) => event.target.select()} />
      )}
      <div className="qr-actions">
        <button type="button" className="pearl-btn pearl-btn-ghost qr-btn" onClick={handleCopy}>
          {copied ? 'Copied!' : 'Copy code'}
        </button>
        {onNewCode && (
          <button type="button" className="pearl-btn pearl-btn-primary qr-btn" onClick={onNewCode}>
            New code
          </button>
        )}
      </div>
    </div>
  );
}
