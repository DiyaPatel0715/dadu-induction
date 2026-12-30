import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import './QrScanner.css';

/**
 * Shared QR scanner used by Vendors and Clubs:
 * - Opens device camera (rear preferred) and decodes frames with jsQR.
 * - Always offers a paste-code fallback for desktop demos or denied camera permissions.
 */
export function QrScanner({ value, onChange, label = 'Guest payment code' }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const rafRef = useRef(0);
  const streamRef = useRef(null);

  const [scanning, setScanning] = useState(false);
  const [camError, setCamError] = useState('');

  function stopCamera() {
    window.cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  }

  useEffect(() => () => stopCamera(), []);

  async function startCamera() {
    setCamError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Camera is not available here. Paste the payment code below instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);

      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();

      const scanFrame = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        if (!v || !c || !streamRef.current) return;
        if (v.readyState === v.HAVE_ENOUGH_DATA) {
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const imageData = ctx.getImageData(0, 0, c.width, c.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (decoded?.data) {
            onChange(decoded.data.trim());
            stopCamera();
            return;
          }
        }
        rafRef.current = window.requestAnimationFrame(scanFrame);
      };
      rafRef.current = window.requestAnimationFrame(scanFrame);
    } catch {
      stopCamera();
      setCamError('Could not open camera. Check permission or paste the payment code below.');
    }
  }

  return (
    <div className="qrs-wrap">
      <div className="qrs-top">
        <label className="pearl-label" htmlFor="qrs-input">{label}</label>
        <button
          type="button"
          className={`pearl-btn qrs-cam-btn ${scanning ? 'pearl-btn-primary' : 'pearl-btn-secondary'}`}
          onClick={scanning ? stopCamera : startCamera}
        >
          {scanning ? 'Stop camera' : 'Scan with camera'}
        </button>
      </div>

      {camError && <p className="pearl-error qrs-err" role="alert">{camError}</p>}

      <div className={`qrs-video-box ${scanning ? 'is-active' : ''}`}>
        <video ref={videoRef} className="qrs-video" playsInline muted />
        <canvas ref={canvasRef} className="sr-only" />
      </div>

      <textarea
        id="qrs-input"
        rows={2}
        className="pearl-input qrs-textarea"
        placeholder="Scan QR or paste the payment code here…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
