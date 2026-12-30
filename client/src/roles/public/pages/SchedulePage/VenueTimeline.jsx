import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  formatConcertRange,
  formatSessionRange,
  getIstHourValue,
} from '../../../../shared/utils/time.js';

const HOURS = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
const TIMELINE_START = 10;
const TIMELINE_SPAN = 20; // 10:00 -> 30:00 (+06:00 overnight)

function formatAxisHour(h) {
  if (h === 24) return '24:00';
  if (h > 24) return `+${String(h - 24).padStart(2, '0')}:00`;
  return `${String(h).padStart(2, '0')}:00`;
}

/**
 * Interactive Venue Timeline with:
 * - Always-visible purple horizontal scrollbars at both top & bottom (synced)
 * - Left/Right arrow buttons, click-and-drag, Shift + wheel, Arrow keys, touch swipe
 * - Sticky venue names column + sticky unclipped time axis header
 * - Separate faded 18:00–21:00 "Soundcheck" block before 21:00–24:00 concert block
 * - Full event title shown on hover/focus and on tap (modal)
 */
export function VenueTimeline({ day, dayDate, venueRows, onSelectSession }) {
  const topScrollRef = useRef(null);
  const mainScrollRef = useRef(null);
  const canvasRef = useRef(null);
  const syncingRef = useRef(false);
  const dragRef = useRef({ active: false, startX: 0, startScrollLeft: 0, moved: false });

  const [spacerWidth, setSpacerWidth] = useState(1480);
  const [hoveredInfo, setHoveredInfo] = useState(null);
  const [dragging, setDragging] = useState(false);

  // Keep top scrollbar dummy track width matched to actual scrollable timeline width
  useEffect(() => {
    const updateWidth = () => {
      const mainEl = mainScrollRef.current;
      if (mainEl) {
        setSpacerWidth(mainEl.scrollWidth);
      }
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    if (canvasRef.current) ro.observe(canvasRef.current);
    if (mainScrollRef.current) ro.observe(mainScrollRef.current);
    return () => ro.disconnect();
  }, [venueRows]);

  function syncScroll(source) {
    if (syncingRef.current) return;
    const topEl = topScrollRef.current;
    const mainEl = mainScrollRef.current;
    if (!topEl || !mainEl) return;
    syncingRef.current = true;
    if (source === 'top') {
      mainEl.scrollLeft = topEl.scrollLeft;
    } else {
      topEl.scrollLeft = mainEl.scrollLeft;
    }
    window.requestAnimationFrame(() => {
      syncingRef.current = false;
    });
  }

  function nudge(deltaPx) {
    const mainEl = mainScrollRef.current;
    if (!mainEl) return;
    mainEl.scrollBy({ left: deltaPx, behavior: 'smooth' });
  }

  function handleWheel(e) {
    if (!e.shiftKey) return;
    const mainEl = mainScrollRef.current;
    if (!mainEl) return;
    const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
    if (delta !== 0) {
      e.preventDefault();
      mainEl.scrollLeft += delta;
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      nudge(220);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      nudge(-220);
    }
  }

  function handleMouseDown(e) {
    if (e.button !== 0) return;
    // Allow normal click on links; buttons can still drag horizontally if moved > 6px
    if (e.target.closest('a')) return;
    const mainEl = mainScrollRef.current;
    if (!mainEl) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: mainEl.scrollLeft,
      moved: false,
    };
  }

  function handleMouseMove(e) {
    if (!dragRef.current.active) return;
    const mainEl = mainScrollRef.current;
    if (!mainEl) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 6) {
      dragRef.current.moved = true;
      if (!dragging) setDragging(true);
    }
    if (dragRef.current.moved) {
      mainEl.scrollLeft = dragRef.current.startScrollLeft - dx;
    }
  }

  function handleMouseUp() {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
    // Reset moved flag after click event phase completes
    window.setTimeout(() => {
      dragRef.current.moved = false;
    }, 0);
  }

  function handleBarClick(s) {
    if (dragRef.current.moved) return;
    onSelectSession(s);
  }

  return (
    <section className="pearl-panel timeline-wrap" aria-label={`Day ${day} timeline by venue`}>
      <div className="timeline-toolbar">
        <p className="pearl-muted timeline-hint">
          Scroll sideways to see later and overnight events.
        </p>
        <div className="timeline-arrows" role="group" aria-label="Scroll timeline">
          <button
            type="button"
            className="pearl-btn pearl-btn-ghost timeline-arrow-btn"
            onClick={() => nudge(-300)}
            aria-label="Scroll timeline left"
          >
            ◀ Left
          </button>
          <button
            type="button"
            className="pearl-btn pearl-btn-ghost timeline-arrow-btn"
            onClick={() => nudge(300)}
            aria-label="Scroll timeline right"
          >
            Right ▶
          </button>
        </div>
      </div>

      {/* Full event title preview on hover/focus (never clipped on narrow bars) */}
      <div className="timeline-preview" role="status" aria-live="polite">
        {hoveredInfo ? (
          <>
            <strong className="timeline-preview-title">{hoveredInfo.title}</strong>
            <span className="pearl-muted"> · {hoveredInfo.time} · {hoveredInfo.venue}</span>
          </>
        ) : (
          <span className="pearl-muted">
            Hover or tap any event block to read its full name and details. Drag, use Shift + wheel, or press ← / → keys to scroll.
          </span>
        )}
      </div>

      {/* Top always-visible purple horizontal scrollbar */}
      <div
        ref={topScrollRef}
        className="timeline-top-scroll"
        aria-label="Top horizontal timeline scrollbar"
        onScroll={() => syncScroll('top')}
      >
        <div style={{ width: `${spacerWidth}px`, height: '1px' }} />
      </div>

      {/* Main timeline scroll area with sticky Venue column & sticky Time header */}
      <div
        ref={mainScrollRef}
        className={`timeline-scroll ${dragging ? 'is-dragging' : ''}`}
        tabIndex={0}
        aria-label="Venue timeline grid"
        onScroll={() => syncScroll('main')}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div ref={canvasRef} className="timeline-canvas">
          <div className="timeline-axis">
            <div className="timeline-venue-col timeline-corner">Venue</div>
            <div className="timeline-track timeline-ticks">
              {HOURS.map((h, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === HOURS.length - 1;
                return (
                  <span
                    key={h}
                    className={`timeline-tick ${isFirst ? 'is-first' : ''} ${isLast ? 'is-last' : ''}`}
                    style={{ left: `${((h - TIMELINE_START) / TIMELINE_SPAN) * 100}%` }}
                  >
                    {formatAxisHour(h)}
                  </span>
                );
              })}
            </div>
          </div>

          {venueRows.map((row) => (
            <div key={row.venueSlug} className="timeline-row">
              <div className="timeline-venue-col">
                <Link to={`/map?venue=${row.svgGroupId}`} className="timeline-venue-link">
                  {row.venueName}
                </Link>
              </div>
              <div className="timeline-track">
                {row.items.map((s) => {
                  const fullRange = s.is_concert
                    ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                    : formatSessionRange(s.starts_at, s.ends_at, s.is_overnight);

                  // Concerts split into faded Soundcheck (18:00–21:00) + bright Show (21:00–24:00)
                  if (s.is_concert && s.stage_starts_at) {
                    const holdStart = Math.max(TIMELINE_START, getIstHourValue(s.starts_at, dayDate));
                    const stageStart = Math.max(TIMELINE_START, getIstHourValue(s.stage_starts_at, dayDate));
                    const endH = Math.min(TIMELINE_START + TIMELINE_SPAN, getIstHourValue(s.ends_at, dayDate));

                    const scLeft = ((holdStart - TIMELINE_START) / TIMELINE_SPAN) * 100;
                    const scWidth = Math.max(3, ((stageStart - holdStart) / TIMELINE_SPAN) * 100);
                    const showLeft = ((stageStart - TIMELINE_START) / TIMELINE_SPAN) * 100;
                    const showWidth = Math.max(6, ((endH - stageStart) / TIMELINE_SPAN) * 100);

                    return (
                      <div key={s.session_id} className="timeline-concert-group">
                        {stageStart > holdStart && (
                          <button
                            type="button"
                            className="timeline-bar bar-soundcheck"
                            style={{ left: `${scLeft}%`, width: `${scWidth}%` }}
                            onClick={() => handleBarClick(s)}
                            onMouseEnter={() =>
                              setHoveredInfo({
                                title: `${s.title} — Soundcheck`,
                                time: '6 PM – 9 PM',
                                venue: s.venue_name,
                              })
                            }
                            onFocus={() =>
                              setHoveredInfo({
                                title: `${s.title} — Soundcheck`,
                                time: '6 PM – 9 PM',
                                venue: s.venue_name,
                              })
                            }
                            onMouseLeave={() => setHoveredInfo(null)}
                            onBlur={() => setHoveredInfo(null)}
                            title={`${s.title} — Soundcheck (6 PM – 9 PM)`}
                          >
                            <span className="timeline-bar-title">Soundcheck</span>
                            <span className="timeline-bar-time">6 PM – 9 PM</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="timeline-bar bar-concert"
                          style={{ left: `${showLeft}%`, width: `${showWidth}%` }}
                          onClick={() => handleBarClick(s)}
                          onMouseEnter={() =>
                            setHoveredInfo({
                              title: s.title,
                              time: fullRange,
                              venue: s.venue_name,
                            })
                          }
                          onFocus={() =>
                            setHoveredInfo({
                              title: s.title,
                              time: fullRange,
                              venue: s.venue_name,
                            })
                          }
                          onMouseLeave={() => setHoveredInfo(null)}
                          onBlur={() => setHoveredInfo(null)}
                          title={`${s.title} (${fullRange})`}
                        >
                          <span className="timeline-bar-title">{s.title}</span>
                          <span className="timeline-bar-time">{fullRange}</span>
                        </button>
                      </div>
                    );
                  }

                  const startH = Math.max(TIMELINE_START, getIstHourValue(s.starts_at, dayDate));
                  const endH = Math.min(TIMELINE_START + TIMELINE_SPAN, getIstHourValue(s.ends_at, dayDate));
                  const leftPct = ((startH - TIMELINE_START) / TIMELINE_SPAN) * 100;
                  const widthPct = Math.max(6, ((endH - startH) / TIMELINE_SPAN) * 100);
                  const tone = s.is_overnight
                    ? 'bar-overnight'
                    : s.wallet_mode !== 'free'
                      ? 'bar-paid'
                      : 'bar-default';

                  return (
                    <button
                      key={s.session_id}
                      type="button"
                      className={`timeline-bar ${tone}`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      onClick={() => handleBarClick(s)}
                      onMouseEnter={() =>
                        setHoveredInfo({
                          title: s.title,
                          time: `${s.is_overnight ? 'Overnight · ' : ''}${fullRange}`,
                          venue: s.venue_name,
                        })
                      }
                      onFocus={() =>
                        setHoveredInfo({
                          title: s.title,
                          time: `${s.is_overnight ? 'Overnight · ' : ''}${fullRange}`,
                          venue: s.venue_name,
                        })
                      }
                      onMouseLeave={() => setHoveredInfo(null)}
                      onBlur={() => setHoveredInfo(null)}
                      title={`${s.title} (${fullRange})`}
                    >
                      <span className="timeline-bar-title">{s.title}</span>
                      <span className="timeline-bar-time">
                        {s.is_overnight ? 'OVERNIGHT · ' : ''}
                        {fullRange}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
