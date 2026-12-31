import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import {
  formatCalendarDate,
  formatConcertRange,
  formatRupees,
  formatSessionRange,
  formatWaitEstimate,
  GOOGLE_MAPS_CAMPUS_URL,
  sortMenuByWait,
} from '../../../../shared/utils/time.js';
import './MapPage.css';

const VENUE_LABELS = {
  'venue-amphitheatre': 'Amphitheatre',
  'venue-audi': 'Auditorium',
  'venue-b-block': 'B Block',
  'venue-d-block': 'D Block (4 rooms)',
  'venue-gate': 'Main Gate',
  'venue-lib-lawns': 'Lib Lawns',
  'venue-library': 'Library',
  'venue-ltc-lobby': 'LTC Lobby',
  'venue-new-acad-north': 'New Acad North',
  'venue-new-acad-south': 'New Acad South',
  'venue-rocks': 'Rocks',
  'venue-stage': 'Concert Stage (Lib Lawns)',
};

const MIN_SCALE = 1;
const MAX_SCALE = 3;

export function MapPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const svgContainerRef = useRef(null);
  const dragRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0, moved: false });
  const pinchRef = useRef({ active: false, startDist: 0, startScale: 1 });

  const [svgMarkup, setSvgMarkup] = useState('');
  const [fest, setFest] = useState(null);
  const [venues, setVenues] = useState([]);
  const [stalls, setStalls] = useState([]);
  const [selectedId, setSelectedId] = useState(
    searchParams.get('venue') || searchParams.get('stall') || ''
  );
  const [venueDetail, setVenueDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState('');

  // Zoom & pan state (transform-only for smooth mobile 60fps)
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [mobileView, setMobileView] = useState('map'); // 'map' | 'list'
  const [sortByWait, setSortByWait] = useState(false);

  const loadStalls = useCallback(() => {
    apiFetch('/stalls')
      .then((s) => setStalls(s.stalls || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/pearl-campus-map-v2.svg')
      .then((r) => {
        if (!r.ok) throw new Error('Could not load pearl-campus-map-v2.svg');
        return r.text();
      })
      .then(setSvgMarkup)
      .catch((err) => setError(err.message));

    Promise.all([apiFetch('/fest'), apiFetch('/venues'), apiFetch('/stalls')])
      .then(([f, v, s]) => {
        setFest(f.fest);
        setVenues(v.venues || []);
        setStalls(s.stalls || []);
      })
      .catch((err) => setError(err.message));
  }, []);

  // Live SSE updates when vendors change wait times or availability (no page reload)
  useEffect(() => {
    const stream = new EventSource('/api/stalls/stream');
    stream.addEventListener('updated', () => loadStalls());
    return () => stream.close();
  }, [loadStalls]);

  const stallBySvgId = useMemo(() => {
    const map = new Map();
    for (const s of stalls) map.set(s.svg_group_id, s);
    return map;
  }, [stalls]);

  const uniqueVenueGroups = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const v of venues) {
      if (seen.has(v.svg_group_id)) continue;
      seen.add(v.svg_group_id);
      list.push({
        svgGroupId: v.svg_group_id,
        label: VENUE_LABELS[v.svg_group_id] || v.name,
      });
    }
    return list;
  }, [venues]);

  const selectHotspot = useCallback(
    (id) => {
      if (!id) return;
      setSelectedId(id);
      const next = new URLSearchParams();
      if (id.startsWith('stall-')) next.set('stall', id);
      else next.set('venue', id);
      setSearchParams(next, { replace: true });
    },
    [setSearchParams]
  );

  // Load venue events whenever a venue-* hotspot is selected
  useEffect(() => {
    if (!selectedId || !selectedId.startsWith('venue-')) {
      setVenueDetail(null);
      return;
    }
    setLoadingDetail(true);
    setError('');
    apiFetch(`/venues/${selectedId}/events`)
      .then(setVenueDetail)
      .catch((err) => setError(err.message))
      .finally(() => setLoadingDetail(false));
  }, [selectedId]);

  // Enhance inline SVG: make every venue-* and stall-* clickable & keyboard accessible
  useEffect(() => {
    const container = svgContainerRef.current;
    if (!container || !svgMarkup) return undefined;

    const svgEl = container.querySelector('svg');
    if (svgEl) {
      svgEl.setAttribute('role', 'group');
      svgEl.setAttribute('aria-label', 'Interactive PEARL campus map (not to scale)');
      svgEl.classList.add('pearl-map-svg');
    }

    const hotspots = container.querySelectorAll('[id^="venue-"], [id^="stall-"]');
    const cleanups = [];

    hotspots.forEach((el) => {
      const id = el.getAttribute('id');
      const stall = stallBySvgId.get(id);
      const label = stall
        ? `${stall.name} food stall menu`
        : `${VENUE_LABELS[id] || id} events`;

      el.classList.add('map-hotspot');
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.setAttribute('aria-label', label);
      el.setAttribute('data-active', id === selectedId ? 'true' : 'false');

      const onClick = (e) => {
        if (dragRef.current.moved) return;
        e.stopPropagation();
        selectHotspot(id);
      };
      const onKeyDown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectHotspot(id);
        }
      };

      el.addEventListener('click', onClick);
      el.addEventListener('keydown', onKeyDown);
      cleanups.push(() => {
        el.removeEventListener('click', onClick);
        el.removeEventListener('keydown', onKeyDown);
      });
    });

    return () => cleanups.forEach((fn) => fn());
  }, [svgMarkup, selectedId, stallBySvgId, selectHotspot]);

  // Pan & pinch-zoom handlers
  function clampScale(next) {
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
  }

  function zoomBy(delta) {
    setScale((prev) => {
      const next = clampScale(Number((prev + delta).toFixed(2)));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }

  function resetView() {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }

  function onPointerDown(e) {
    if (scale <= 1 || e.pointerType === 'touch') return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
  }

  function onPointerMove(e) {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
    setPan({ x: dragRef.current.originX + dx, y: dragRef.current.originY + dy });
  }

  function onPointerUp() {
    dragRef.current.active = false;
    window.setTimeout(() => {
      dragRef.current.moved = false;
    }, 0);
  }

  function onTouchStart(e) {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchRef.current = { active: true, startDist: dist, startScale: scale };
      dragRef.current.active = false;
    } else if (e.touches.length === 1 && scale > 1) {
      dragRef.current = {
        active: true,
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        originX: pan.x,
        originY: pan.y,
        moved: false,
      };
    }
  }

  function onTouchMove(e) {
    if (pinchRef.current.active && e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const nextScale = clampScale((dist / pinchRef.current.startDist) * pinchRef.current.startScale);
      setScale(nextScale);
      if (nextScale === 1) setPan({ x: 0, y: 0 });
    } else if (dragRef.current.active && e.touches.length === 1) {
      const dx = e.touches[0].clientX - dragRef.current.startX;
      const dy = e.touches[0].clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
      setPan({ x: dragRef.current.originX + dx, y: dragRef.current.originY + dy });
    }
  }

  function onTouchEnd() {
    pinchRef.current.active = false;
    dragRef.current.active = false;
    window.setTimeout(() => {
      dragRef.current.moved = false;
    }, 0);
  }

  const selectedStall = selectedId.startsWith('stall-') ? stallBySvgId.get(selectedId) : null;
  const dayDateMap = {
    1: fest?.day1_date || '2027-01-22',
    2: fest?.day2_date || '2027-01-23',
    3: fest?.day3_date || '2027-01-24',
  };

  const sessionsByDay = useMemo(() => {
    const groups = { 1: [], 2: [], 3: [] };
    for (const s of venueDetail?.sessions || []) {
      groups[s.display_day]?.push(s);
    }
    return groups;
  }, [venueDetail]);

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell map-page">
      <header className="pearl-panel map-header">
        <div>
          <p className="pearl-kicker">Interactive Campus Map · Not to scale</p>
          <h1 className="map-title">Venues &amp; Food Stalls</h1>
          <p className="pearl-muted map-sub">
            Tap any venue, stage, or food stall to see events or menus. Pinch or use + / − to zoom on phones.
          </p>
        </div>
        <div className="map-header-actions">
          <a
            href={GOOGLE_MAPS_CAMPUS_URL}
            target="_blank"
            rel="noreferrer"
            className="pearl-btn pearl-btn-yellow"
          >
            BITS Hyderabad on Google Maps ↗
          </a>
        </div>
      </header>

      {error && <p className="pearl-error" role="alert">{error}</p>}

      {/* Mobile Map / List quick switch */}
      <div className="map-mode-switch" role="group" aria-label="Map view switch">
        <button
          type="button"
          className={`pearl-btn ${mobileView === 'map' ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
          onClick={() => setMobileView('map')}
          aria-pressed={mobileView === 'map'}
        >
          Map View
        </button>
        <button
          type="button"
          className={`pearl-btn ${mobileView === 'list' ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
          onClick={() => setMobileView('list')}
          aria-pressed={mobileView === 'list'}
        >
          List View
        </button>
      </div>

      <div className="map-layout">
        {/* Interactive SVG viewport */}
        <section
          className={`pearl-panel map-stage-card ${mobileView === 'list' ? 'hide-on-mobile' : ''}`}
          aria-label="Campus map canvas"
        >
          <div className="map-zoom-bar">
            <span className="pearl-muted map-zoom-label">Zoom: {Math.round(scale * 100)}%</span>
            <div className="map-zoom-btns">
              <button type="button" className="pearl-btn pearl-btn-ghost map-zbtn" onClick={() => zoomBy(0.35)} aria-label="Zoom in">
                +
              </button>
              <button type="button" className="pearl-btn pearl-btn-ghost map-zbtn" onClick={() => zoomBy(-0.35)} aria-label="Zoom out">
                −
              </button>
              <button type="button" className="pearl-btn pearl-btn-ghost map-zbtn" onClick={resetView}>
                Reset
              </button>
            </div>
          </div>

          <div
            className={`map-viewport ${scale > 1 ? 'is-zoomed' : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          >
            <div
              ref={svgContainerRef}
              className="map-transform"
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
              }}
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          </div>
        </section>

        {/* Solid high-contrast detail panel for selected venue or stall */}
        <aside className="pearl-panel map-detail" aria-live="polite">
          {!selectedId && (
            <>
              <p className="pearl-kicker">Select a spot</p>
              <h2>Tap any venue or stall</h2>
              <p className="pearl-muted">
                Venues show their Day 1–3 events. Food stalls show their full ₹ menu.
                You can also browse everything from the accessible list below.
              </p>
            </>
          )}

          {selectedStall && (
            <>
              <div className="detail-badges">
                <span className="pearl-chip pearl-chip-yellow">Food Stall</span>
                <span className={`pearl-chip ${selectedStall.is_open ? 'pearl-chip-cyan' : 'pearl-chip-pink'}`}>
                  {selectedStall.is_open ? 'Open' : 'Closed'}
                </span>
              </div>
              <h2 className="detail-title">{selectedStall.name}</h2>
              <p className="pearl-muted detail-copy">{selectedStall.description}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
                <span className="pearl-muted" style={{ fontSize: '0.78rem' }}>
                  Wait times are estimates.
                </span>
                <button
                  type="button"
                  className={`pearl-btn ${sortByWait ? 'pearl-btn-yellow' : 'pearl-btn-ghost'}`}
                  style={{ minHeight: 32, padding: '0.2rem 0.7rem', fontSize: '0.76rem' }}
                  onClick={() => setSortByWait((v) => !v)}
                  aria-pressed={sortByWait}
                >
                  {sortByWait ? 'Sorted: Shortest wait ✓' : 'Sort by shortest wait'}
                </button>
              </div>
              <ul className="stall-menu-list">
                {sortMenuByWait(selectedStall.items, sortByWait).map((item) => {
                  const waitText = item.is_available ? formatWaitEstimate(item.estimated_wait_min) : null;
                  return (
                    <li key={item.id} className="stall-menu-row">
                      <span>
                        {item.name}
                        {!item.is_available ? (
                          <span className="pearl-chip pearl-chip-pink soldout-chip">Sold out</span>
                        ) : waitText ? (
                          <span className="pearl-chip pearl-chip-yellow soldout-chip">{waitText}</span>
                        ) : null}
                      </span>
                      <strong className="stall-price">{formatRupees(item.price_paise)}</strong>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {selectedId.startsWith('venue-') && (
            <>
              <div className="detail-badges">
                <span className="pearl-chip pearl-chip-violet">Venue</span>
                {selectedId === 'venue-d-block' && (
                  <span className="pearl-chip pearl-chip-yellow">4 Rooms</span>
                )}
                {selectedId === 'venue-stage' && (
                  <span className="pearl-chip pearl-chip-pink">Main Stage</span>
                )}
              </div>
              <h2 className="detail-title">{VENUE_LABELS[selectedId] || selectedId}</h2>

              {loadingDetail ? (
                <p className="pearl-muted">Loading venue schedule…</p>
              ) : selectedId === 'venue-gate' ? (
                <>
                  <p className="pearl-muted">
                    Main Campus Entrance — BITS Pilani Hyderabad. Use the campus link below for directions (no individual venue GPS coordinates invented).
                  </p>
                  <a
                    href={GOOGLE_MAPS_CAMPUS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="pearl-btn pearl-btn-secondary"
                  >
                    Open Campus in Google Maps ↗
                  </a>
                </>
              ) : (venueDetail?.sessions || []).length === 0 ? (
                <p className="pearl-muted">No scheduled events at this venue yet.</p>
              ) : (
                <div className="venue-days">
                  {[1, 2, 3].map((d) =>
                    sessionsByDay[d].length > 0 ? (
                      <section key={d} className="venue-day-block">
                        <h3 className="venue-day-heading">
                          Day {d} · {formatCalendarDate(dayDateMap[d])}
                        </h3>
                        <ul className="venue-event-list">
                          {sessionsByDay[d].map((s) => (
                            <li key={s.session_id} className="venue-event-row">
                              <div className="venue-event-top">
                                <strong>{s.title}</strong>
                                {s.is_overnight && (
                                  <span className="pearl-chip pearl-chip-yellow">Overnight</span>
                                )}
                              </div>
                              <span className="pearl-muted venue-event-meta">
                                {s.is_concert
                                  ? formatConcertRange(s.stage_starts_at || s.starts_at, s.ends_at)
                                  : formatSessionRange(s.starts_at, s.ends_at, s.is_overnight)}
                                {selectedId === 'venue-d-block' ? ` · ${s.venue_name}` : ''}
                                {s.club_name ? ` · ${s.club_name}` : ''}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null
                  )}
                  <Link to="/schedule" className="pearl-btn pearl-btn-ghost">
                    Open Full Schedule →
                  </Link>
                </div>
              )}
            </>
          )}
        </aside>
      </div>

      {/* Accessible list mirror of every clickable venue-* and stall-* on the SVG */}
      <section className="map-lists" aria-label="Accessible list of venues and food stalls">
        <div className="pearl-panel">
          <p className="pearl-kicker">All Venues ({uniqueVenueGroups.length})</p>
          <div className="hotspot-chip-grid">
            {uniqueVenueGroups.map((v) => (
              <button
                key={v.svgGroupId}
                type="button"
                className={`pearl-btn hotspot-item ${selectedId === v.svgGroupId ? 'pearl-btn-yellow' : 'pearl-btn-ghost'}`}
                onClick={() => selectHotspot(v.svgGroupId)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pearl-panel">
          <p className="pearl-kicker">Food Stalls ({stalls.length})</p>
          <div className="hotspot-chip-grid">
            {stalls.map((s) => (
              <button
                key={s.svg_group_id}
                type="button"
                className={`pearl-btn hotspot-item ${selectedId === s.svg_group_id ? 'pearl-btn-primary' : 'pearl-btn-ghost'}`}
                onClick={() => selectHotspot(s.svg_group_id)}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
      </section>
      </main>
    </>
  );
}
