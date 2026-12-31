import { query } from '../db/pool.js';
import { getOrLoad } from './readCache.js';

const HAPPENING_CACHE_TTL_MS = 15_000;

/**
 * Pure classification function (exported for boundary & overnight unit tests).
 * Splits sessions against `nowMs` using strict half-open intervals [start, end)
 * so future events are NEVER labelled live, exact end boundaries drop off immediately,
 * and overnight sessions crossing midnight work cleanly.
 */
export function classifySessions(sessions, nowMs) {
  const liveNow = [];
  const upNext = [];

  for (const s of sessions) {
    const startMs = new Date(s.starts_at).getTime();
    const endMs = new Date(s.ends_at).getTime();
    const stageStartMs = s.is_concert && s.stage_starts_at ? new Date(s.stage_starts_at).getTime() : null;

    if (stageStartMs !== null) {
      // Concert: 18:00-21:00 is soundcheck ("up next"), 21:00-24:00 is the live show
      if (nowMs >= stageStartMs && nowMs < endMs) {
        liveNow.push({
          ...s,
          effective_starts_at: s.stage_starts_at,
          is_soundcheck: false,
        });
      } else if (nowMs < stageStartMs) {
        const startsInMin = Math.max(1, Math.ceil((stageStartMs - nowMs) / 60_000));
        upNext.push({
          ...s,
          effective_starts_at: s.stage_starts_at,
          starts_in_min: startsInMin,
          is_soundcheck: nowMs >= startMs,
        });
      }
      continue;
    }

    if (nowMs >= startMs && nowMs < endMs) {
      liveNow.push({
        ...s,
        effective_starts_at: s.starts_at,
        is_soundcheck: false,
      });
    } else if (nowMs < startMs) {
      const startsInMin = Math.max(1, Math.ceil((startMs - nowMs) / 60_000));
      upNext.push({
        ...s,
        effective_starts_at: s.starts_at,
        starts_in_min: startsInMin,
        is_soundcheck: false,
      });
    }
  }

  liveNow.sort((a, b) => new Date(a.ends_at).getTime() - new Date(b.ends_at).getTime());
  upNext.sort((a, b) => new Date(a.effective_starts_at).getTime() - new Date(b.effective_starts_at).getTime());

  return {
    liveNow,
    upNext: upNext.slice(0, 6),
  };
}

/** Determine fest phase ('before' | 'during' | 'after') from DB fest dates and session end times. */
export function computeFestPhase(fest, sessions, nowMs) {
  if (!fest?.day1_date) return 'before';
  const festStartMs = new Date(`${fest.day1_date}T10:00:00+05:30`).getTime();
  let festEndMs = fest.day3_date
    ? new Date(`${fest.day3_date}T23:59:59+05:30`).getTime()
    : festStartMs + 3 * 86_400_000;

  for (const s of sessions) {
    const eMs = new Date(s.ends_at).getTime();
    if (eMs > festEndMs) festEndMs = eMs;
  }

  if (nowMs < festStartMs) return 'before';
  if (nowMs > festEndMs) return 'after';
  return 'during';
}

async function computeHappeningNow({ referenceDate, isPreview }) {
  const nowMs = referenceDate.getTime();
  const windowStartIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
  const windowEndIso = referenceDate.toISOString();

  const [festRes, sessRes, concertsRes, trendingRes, featuredRes] = await Promise.all([
    query(`SELECT fest_name, day1_date, day2_date, day3_date, timezone FROM fest_settings WHERE id = 1`),
    query(`
      SELECT s.id AS session_id, s.display_day, s.starts_at, s.ends_at,
             s.stage_starts_at, s.is_overnight, s.label,
             v.name AS venue_name, v.svg_group_id,
             e.id AS event_id, e.slug AS event_slug, e.title, e.description,
             e.poster_url, e.is_concert, e.billing_tier, e.wallet_mode, e.entry_fee_paise,
             e.is_featured, c.name AS club_name, c.slug AS club_slug
      FROM event_sessions s
      JOIN events e ON e.id = s.event_id
      JOIN venues v ON v.id = s.venue_id
      LEFT JOIN clubs c ON c.id = e.club_id
      WHERE e.is_published = TRUE
      ORDER BY s.starts_at ASC, e.title ASC
    `),
    query(`
      SELECT e.id AS event_id, e.slug, e.title, e.description, e.poster_url,
             e.billing_tier, e.capacity,
             s.id AS session_id, s.display_day, s.starts_at, s.ends_at, s.stage_starts_at,
             v.name AS venue_name, v.svg_group_id
      FROM events e
      JOIN event_sessions s ON s.event_id = e.id
      JOIN venues v ON v.id = s.venue_id
      WHERE e.is_concert = TRUE AND e.is_published = TRUE
      ORDER BY e.billing_tier ASC, s.display_day ASC
    `),
    // Trending stalls: open stalls with orders in the last 60 minutes (ZERO sales figures or buyer details!)
    query(
      `SELECT st.id, st.svg_group_id, st.name,
              COUNT(o.id)::int AS order_count,
              (SELECT MIN(mi.estimated_wait_min)::int
               FROM menu_items mi
               WHERE mi.stall_id = st.id
                 AND mi.is_available = TRUE
                 AND mi.estimated_wait_min IS NOT NULL) AS shortest_wait_min
       FROM stalls st
       JOIN orders o ON o.stall_id = st.id
       WHERE st.is_open = TRUE
         AND o.created_at >= $1
         AND o.created_at <= $2
       GROUP BY st.id, st.svg_group_id, st.name
       HAVING COUNT(o.id) > 0
       ORDER BY COUNT(o.id) DESC, shortest_wait_min ASC NULLS LAST, st.name ASC
       LIMIT 3`,
      [windowStartIso, windowEndIso]
    ),
    // Admin-curated featured attractions for "Coming to PEARL 2027"
    query(`
      SELECT e.id, e.slug, e.title, e.description, e.poster_url,
             e.wallet_mode, e.entry_fee_paise, e.is_featured,
             c.name AS club_name, c.slug AS club_slug
      FROM events e
      LEFT JOIN clubs c ON c.id = e.club_id
      WHERE e.is_published = TRUE AND e.is_featured = TRUE AND e.is_concert = FALSE
      ORDER BY e.title ASC
    `),
  ]);

  const fest = festRes.rows[0] || null;
  const sessions = sessRes.rows;
  const phase = computeFestPhase(fest, sessions, nowMs);
  const { liveNow, upNext } = classifySessions(sessions, nowMs);

  // Attach real sessions to featured events
  const sessionsByEvent = new Map();
  for (const s of sessions) {
    if (!sessionsByEvent.has(s.event_id)) sessionsByEvent.set(s.event_id, []);
    sessionsByEvent.get(s.event_id).push({
      session_id: s.session_id,
      display_day: s.display_day,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      is_overnight: s.is_overnight,
      venue_name: s.venue_name,
      svg_group_id: s.svg_group_id,
    });
  }

  const featuredAttractions = featuredRes.rows.map((ev) => ({
    ...ev,
    sessions: sessionsByEvent.get(ev.id) || [],
  }));

  // Opening day highlights (first non-concert Day 1 sessions — strictly real data)
  const openingDayHighlights = sessions
    .filter((s) => !s.is_concert && s.display_day === 1)
    .slice(0, 4);

  return {
    phase,
    isPreview,
    referenceTime: referenceDate.toISOString(),
    fest,
    concerts: concertsRes.rows,
    liveNow: phase === 'before' ? [] : liveNow,
    upNext: phase === 'after' ? [] : upNext,
    trendingStalls: trendingRes.rows,
    featuredAttractions,
    openingDayHighlights,
  };
}

export async function getHappeningNow({ previewDate = null } = {}) {
  if (previewDate instanceof Date && !Number.isNaN(previewDate.getTime())) {
    // Admin preview is NEVER cached globally and never affects what other visitors see.
    return computeHappeningNow({ referenceDate: previewDate, isPreview: true });
  }
  return getOrLoad('happening:live', HAPPENING_CACHE_TTL_MS, () =>
    computeHappeningNow({ referenceDate: new Date(), isPreview: false })
  );
}
