import { useTabVisible } from '../hooks/useTabVisible.js';
import { MirrorballIcon, NeonSpiral } from './DiscoMotifs.jsx';
import './DiscoBackdrop.css';

/**
 * Shared subtle backdrop for Schedule, Map, and secondary pages.
 * Fixed behind solid panels (z-index: 0, pointer-events: none) so it never
 * reduces contrast, never blocks taps, and never covers the map SVG itself.
 */
export function DiscoBackdrop() {
  const tabVisible = useTabVisible();

  return (
    <div
      className={`disco-backdrop ${tabVisible ? '' : 'is-paused'}`}
      aria-hidden="true"
    >
      <div className="disco-backdrop-grid" />
      <div className="disco-spot disco-spot-1" />
      <div className="disco-spot disco-spot-2" />
      <div className="disco-spot disco-spot-3" />

      <div className="disco-edge-ball disco-edge-ball-left">
        <MirrorballIcon size={96} />
      </div>
      <div className="disco-edge-ball disco-edge-ball-right">
        <MirrorballIcon size={82} />
      </div>
      <div className="disco-edge-spiral disco-edge-spiral-top">
        <NeonSpiral size={130} color="#FF4FB8" />
      </div>
      <div className="disco-edge-spiral disco-edge-spiral-bottom">
        <NeonSpiral size={120} color="#35E6FF" />
      </div>
    </div>
  );
}
