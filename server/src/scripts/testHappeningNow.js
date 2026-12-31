import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { pool, query } from '../db/pool.js';
import { classifySessions, computeFestPhase } from '../services/happeningNowService.js';
import { clearReadCache } from '../services/readCache.js';

async function login(baseUrl, email) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify({ email, password: 'pearl2027' }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

async function req(baseUrl, path, { method = 'GET', cookie = '', body } = {}) {
  const headers = { Connection: 'close' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function run() {
  clearReadCache();

  // --- Part 1: Pure unit tests on overnight & exact time boundaries ---
  const fest = { day1_date: '2027-01-22', day2_date: '2027-01-23', day3_date: '2027-01-24' };
  const sampleSessions = [
    {
      session_id: 's1',
      title: 'Prism Break',
      starts_at: '2027-01-22T10:00:00+05:30',
      ends_at: '2027-01-22T13:00:00+05:30',
      is_concert: false,
      is_overnight: false,
    },
    {
      session_id: 's2',
      title: 'DJ Neon Monsoon',
      starts_at: '2027-01-22T18:00:00+05:30',
      stage_starts_at: '2027-01-22T21:00:00+05:30',
      ends_at: '2027-01-23T00:00:00+05:30',
      is_concert: true,
      is_overnight: false,
    },
    {
      session_id: 's3',
      title: 'Floor Is Lava Cypher',
      starts_at: '2027-01-23T00:00:00+05:30',
      ends_at: '2027-01-23T06:00:00+05:30',
      is_concert: false,
      is_overnight: true,
    },
  ];

  // 1s before fest opens
  assert.equal(computeFestPhase(fest, sampleSessions, Date.parse('2027-01-22T09:59:59+05:30')), 'before');
  const pre = classifySessions(sampleSessions, Date.parse('2027-01-22T09:35:00+05:30'));
  assert.equal(pre.liveNow.length, 0);
  assert.equal(pre.upNext[0].title, 'Prism Break');
  assert.equal(pre.upNext[0].starts_in_min, 25);

  // Exact start boundary
  assert.equal(computeFestPhase(fest, sampleSessions, Date.parse('2027-01-22T10:00:00+05:30')), 'during');
  const open = classifySessions(sampleSessions, Date.parse('2027-01-22T10:00:00+05:30'));
  assert.deepEqual(open.liveNow.map((x) => x.title), ['Prism Break']);

  // Soundcheck window: concert is UP NEXT, NOT LIVE
  const sc = classifySessions(sampleSessions, Date.parse('2027-01-22T19:30:00+05:30'));
  assert.equal(sc.liveNow.length, 0);
  assert.equal(sc.upNext[0].title, 'DJ Neon Monsoon');
  assert.equal(sc.upNext[0].is_soundcheck, true);
  assert.equal(sc.upNext[0].starts_in_min, 90);

  // Concert exact start
  const concertLive = classifySessions(sampleSessions, Date.parse('2027-01-22T21:00:00+05:30'));
  assert.deepEqual(concertLive.liveNow.map((x) => x.title), ['DJ Neon Monsoon']);

  // Exact midnight handover -> concert ends, overnight Cypher starts
  const midnight = classifySessions(sampleSessions, Date.parse('2027-01-23T00:00:00+05:30'));
  assert.deepEqual(midnight.liveNow.map((x) => x.title), ['Floor Is Lava Cypher']);

  // 02:00 AM overnight
  const overnight = classifySessions(sampleSessions, Date.parse('2027-01-23T02:00:00+05:30'));
  assert.deepEqual(overnight.liveNow.map((x) => x.title), ['Floor Is Lava Cypher']);

  // Exact end boundary 06:00 AM
  const overnightEnd = classifySessions(sampleSessions, Date.parse('2027-01-23T06:00:00+05:30'));
  assert.equal(overnightEnd.liveNow.length, 0);

  // After fest
  assert.equal(computeFestPhase(fest, sampleSessions, Date.parse('2027-01-25T00:00:00+05:30')), 'after');
  console.log('[PASS] Pure boundary & overnight tests (exact start, soundcheck, midnight handover, 02:00, 06:00 end, after)');

  // --- Part 2: Live HTTP, preview isolation, privacy & RBAC tests ---
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let origFeatured = null;
  let testEventId = null;

  try {
    const adminCookie = await login(baseUrl, 'admin@pearl.demo');
    const attendeeCookie = await login(baseUrl, 'attendee@pearl.demo');
    const clubCookie = await login(baseUrl, 'club@pearl.demo');

    // Public before-fest state returns Coming to PEARL featured attractions (8 real events)
    const pub = await req(baseUrl, '/api/home/live');
    assert.equal(pub.status, 200);
    assert.equal(pub.json.phase, 'before');
    assert.equal(pub.json.isPreview, false);
    assert.equal(pub.json.liveNow.length, 0);
    const featuredSlugs = pub.json.featuredAttractions.map((e) => e.slug);
    for (const slug of [
      'punchline-fever',
      'neon-party',
      'odyssey',
      'basement-rave',
      'floor-is-lava-cypher',
      'mirrorball-mindgames',
      'casino-rooms',
      'escape-room',
    ]) {
      assert.ok(featuredSlugs.includes(slug), `Missing featured event ${slug}`);
    }
    console.log('[PASS] Before-fest /api/home/live returns phase=before, empty liveNow, and all 8 real featured attractions');

    // Non-admins CANNOT spoof ?previewAt
    const pubSpoof = await req(baseUrl, '/api/home/live?previewAt=2027-01-22T21:30:00%2B05:30');
    assert.equal(pubSpoof.json.isPreview, false);
    assert.equal(pubSpoof.json.phase, 'before');
    const attSpoof = await req(baseUrl, '/api/home/live?previewAt=2027-01-22T21:30:00%2B05:30', { cookie: attendeeCookie });
    assert.equal(attSpoof.json.isPreview, false);
    const clubSpoof = await req(baseUrl, '/api/home/live?previewAt=2027-01-22T21:30:00%2B05:30', { cookie: clubCookie });
    assert.equal(clubSpoof.json.isPreview, false);

    // Admin preview works & does NOT leak to other visitors
    const admConcert = await req(baseUrl, '/api/home/live?previewAt=2027-01-22T21:30:00%2B05:30', { cookie: adminCookie });
    assert.equal(admConcert.json.isPreview, true);
    assert.equal(admConcert.json.phase, 'during');
    assert.ok(admConcert.json.liveNow.some((s) => s.event_slug === 'dj-neon-monsoon'));

    const admOvernight = await req(baseUrl, '/api/home/live?previewAt=2027-01-23T02:00:00%2B05:30', { cookie: adminCookie });
    assert.equal(admOvernight.json.isPreview, true);
    assert.ok(admOvernight.json.liveNow.some((s) => s.event_slug === 'floor-is-lava-cypher' && s.is_overnight));

    const admOvernightQuiz = await req(baseUrl, '/api/home/live?previewAt=2027-01-24T03:00:00%2B05:30', { cookie: adminCookie });
    assert.ok(admOvernightQuiz.json.liveNow.some((s) => s.event_slug === 'mirrorball-mindgames' && s.is_overnight));

    // Confirm public visitor still sees real live time (no leak!)
    const pubAfter = await req(baseUrl, '/api/home/live');
    assert.equal(pubAfter.json.isPreview, false);
    assert.equal(pubAfter.json.phase, 'before');
    console.log('[PASS] Admin previewAt works (concert + both overnight events) and never affects other visitors');

    // Privacy check: trendingStalls exposes zero sales figures or buyer details
    for (const st of admConcert.json.trendingStalls) {
      assert.equal(st.total_paise, undefined);
      assert.equal(st.revenue, undefined);
      assert.equal(st.buyer, undefined);
      assert.equal(st.email, undefined);
    }
    console.log('[PASS] Trending stalls expose zero sales figures or buyer details');

    // Featured toggle RBAC: only admin can PATCH /api/admin/events/:id/featured
    const targetEv = (await query("SELECT id, is_featured FROM events WHERE slug = 'prism-break'")).rows[0];
    testEventId = targetEv.id;
    origFeatured = targetEv.is_featured;

    assert.equal(
      (await req(baseUrl, `/api/admin/events/${testEventId}/featured`, {
        method: 'PATCH',
        body: { isFeatured: true },
      })).status,
      401
    );
    assert.equal(
      (await req(baseUrl, `/api/admin/events/${testEventId}/featured`, {
        method: 'PATCH',
        cookie: clubCookie,
        body: { isFeatured: true },
      })).status,
      403
    );

    const toggleOn = await req(baseUrl, `/api/admin/events/${testEventId}/featured`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { isFeatured: true },
    });
    assert.equal(toggleOn.status, 200);
    assert.equal(toggleOn.json.event.is_featured, true);

    // Cache must invalidate immediately so public /api/home/live sees Prism Break right away!
    const afterToggle = await req(baseUrl, '/api/home/live');
    assert.ok(afterToggle.json.featuredAttractions.some((e) => e.slug === 'prism-break'));
    console.log('[PASS] Admin Featured toggle enforces RBAC (401/403) and invalidates home cache immediately');

    console.log('\nALL HAPPENING NOW, OVERNIGHT & FEATURED TESTS PASSED.');
  } catch (err) {
    console.error('[FAIL]', err);
    process.exitCode = 1;
  } finally {
    if (testEventId !== null && origFeatured !== null) {
      await query('UPDATE events SET is_featured = $1 WHERE id = $2', [origFeatured, testEventId]);
    }
    clearReadCache();
    server.close();
    await pool.end();
  }
}

run();
