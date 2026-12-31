import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { pool, withTransaction } from './pool.js';

// Fest dates: 22–24 January 2027 (Asia/Kolkata = +05:30). Admin can edit in fest_settings.
const DAY_DATES = {
  1: '2027-01-22',
  2: '2027-01-23',
  3: '2027-01-24',
  4: '2027-01-25', // used only for Day 3 midnight rollover if needed
};

/** Build an IST timestamp from fest day number (1..3) and HH:MM (24:00 rolls to next day 00:00). */
function ist(day, hhmm) {
  let d = day;
  let [h, m] = hhmm.split(':').map(Number);
  if (h >= 24) {
    d += Math.floor(h / 24);
    h = h % 24;
  }
  const dateStr = DAY_DATES[d];
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateStr}T${pad(h)}:${pad(m)}:00+05:30`;
}

const CLUBS = [
  ['music', 'Music Club', 'Music', 'Live bands, vocal jams, and indie sets across campus.'],
  ['cypher', 'Cypher', 'Dance', 'Street, hip-hop, and freestyle dance battles.'],
  ['swaranjali', 'Swaranjali', 'Classical', 'Hindustani and Carnatic classical showcases.'],
  ['safl', 'SAFL', 'Literary & Languages', 'Foreign languages, culture, and translation challenges.'],
  ['shades', 'Shades', 'Art', 'Fine arts, installations, and colour workshops.'],
  ['fashion', 'Fashion Club', 'Fashion', 'Runway, styling, and costume design.'],
  ['quiz', 'Quiz Club', 'Quiz', 'Pop-culture, general, and overnight trivia marathons.'],
  ['comedy', 'Comedy Club', 'Comedy', 'Stand-up, improv, and open-mic nights.'],
  ['crimson-curtain', 'Crimson Curtain', 'Drama', 'Stage plays, street theatre, and experimental drama.'],
  ['designers-anonymous', 'Designers Anonymous', 'Design', 'Visual design jams, posters, and motion art.'],
  ['elas', 'ELAS', 'Literary & Art', 'English literature, creative writing, and zines.'],
  ['esports', 'Esports Club', 'Gaming', 'Competitive LAN tournaments and arcade brackets.'],
  ['gourmet', 'Gourmet Club', 'Food', 'Cook-offs, plating battles, and tasting stalls.'],
  ['hindi-tarang', 'Hindi Tarang', 'Literary', 'Poetry, mushaira, and Hindi cultural showcases.'],
  ['journal-club', 'Journal Club', 'Journalism', 'Campus reporting, satire, and storytelling battles.'],
  ['mhsg', 'MHSG', 'Wellness', 'Mental Health Support Group — calm space and mindful crafts.'],
  ['vfx', 'VFX Club', 'Media', 'Green-screen compositing, CGI, and editing sprints.'],
  ['lsd', 'Light & Sound Dept', 'Production', 'Stage lighting, DJ production, and late-night raves.'],
  ['dora', 'DoRA', 'Recreational Arts', 'Dept of Recreational Arts — casino, escape room, and tattoos.'],
  ['pearl-core', 'PEARL Proshows', 'Concerts', 'Headline concert production on Library Lawns.'],
];

// Matches pearl-campus-map-v2.svg IDs exactly.
const VENUES = [
  // Parent D Block is NON-BOOKABLE so it can never conflict with its own sub-rooms.
  { slug: 'd-block', name: 'D Block', svg_group_id: 'venue-d-block', capacity: 400, is_bookable: false, is_landmark: false },
  { slug: 'd-block-casino', name: 'D Block – Casino', svg_group_id: 'venue-d-block', parent: 'd-block', capacity: 120, is_bookable: true },
  { slug: 'd-block-escape', name: 'D Block – Escape Room', svg_group_id: 'venue-d-block', parent: 'd-block', capacity: 40, is_bookable: true },
  { slug: 'd-block-tattoo', name: 'D Block – Tattoo Studio', svg_group_id: 'venue-d-block', parent: 'd-block', capacity: 60, is_bookable: true },
  { slug: 'd-block-quiz', name: 'D Block – Quiz Hall', svg_group_id: 'venue-d-block', parent: 'd-block', capacity: 180, is_bookable: true },
  { slug: 'amphitheatre', name: 'Amphitheatre', svg_group_id: 'venue-amphitheatre', capacity: 800, is_bookable: true },
  { slug: 'audi', name: 'Auditorium', svg_group_id: 'venue-audi', capacity: 600, is_bookable: true },
  { slug: 'b-block', name: 'B Block', svg_group_id: 'venue-b-block', capacity: 250, is_bookable: true },
  { slug: 'gate', name: 'Main Gate', svg_group_id: 'venue-gate', capacity: 0, is_bookable: false, is_landmark: true },
  { slug: 'lib-lawns', name: 'Lib Lawns', svg_group_id: 'venue-lib-lawns', capacity: 3500, is_bookable: true },
  { slug: 'stage', name: 'Concert Stage (Lib Lawns)', svg_group_id: 'venue-stage', capacity: 3500, is_bookable: false, is_landmark: true },
  { slug: 'library', name: 'Library', svg_group_id: 'venue-library', capacity: 200, is_bookable: true },
  { slug: 'ltc-lobby', name: 'LTC Lobby', svg_group_id: 'venue-ltc-lobby', capacity: 350, is_bookable: true },
  { slug: 'new-acad-north', name: 'New Acad North', svg_group_id: 'venue-new-acad-north', capacity: 300, is_bookable: true },
  { slug: 'new-acad-south', name: 'New Acad South', svg_group_id: 'venue-new-acad-south', capacity: 350, is_bookable: true },
  { slug: 'rocks', name: 'Rocks', svg_group_id: 'venue-rocks', capacity: 500, is_bookable: true },
];

const STALLS = [
  {
    svg_group_id: 'stall-1',
    name: 'Mirrorball Momos',
    vendorEmail: 'vendor@pearl.demo',
    description: 'Steamed and tossed momos under the disco lights.',
    items: [
      ['Veg Momos', 8000, 8],
      ['Chicken Momos', 11000, 12],
      ['Peri Peri Momos', 12000, 14],
    ],
  },
  {
    svg_group_id: 'stall-2',
    name: 'Disco Dosa',
    vendorEmail: 'vendor2@pearl.demo',
    description: 'Crisp late-night dosas straight off the tawa.',
    items: [
      ['Plain Dosa', 6000, 6],
      ['Masala Dosa', 8000, 10],
      ['Cheese Dosa', 10000, 12],
    ],
  },
  {
    svg_group_id: 'stall-3',
    name: 'Biryani Boogie',
    vendorEmail: 'vendor3@pearl.demo',
    description: 'Slow-cooked Hyderabadi biryani for the main-stage crowd.',
    items: [
      ['Veg Biryani', 14000, 15],
      ['Chicken Biryani', 18000, 18],
      ['Double Masala (Add-on)', 6000, 5],
    ],
  },
  {
    svg_group_id: 'stall-4',
    name: 'Chaat Fever',
    vendorEmail: 'vendor4@pearl.demo',
    description: 'Tangy street-style chaat classics.',
    items: [
      ['Pani Puri', 5000, 5],
      ['Bhel Puri', 6000, 7],
      ['Dahi Papdi', 7000, 8],
    ],
  },
  {
    svg_group_id: 'stall-5',
    name: 'Groovy Grills',
    vendorEmail: 'vendor5@pearl.demo',
    description: 'Hot kathi rolls and loaded fries.',
    items: [
      ['Paneer Roll', 10000, 12],
      ['Chicken Roll', 13000, 15],
      ['Fries', 8000, 10],
    ],
  },
  {
    svg_group_id: 'stall-6',
    name: 'Neon Shakes',
    vendorEmail: 'vendor6@pearl.demo',
    description: 'Chilled shakes and coolers to beat the crowd heat.',
    items: [
      ['Cold Coffee', 7000, 7],
      ['Oreo Shake', 10000, 10],
      ['Lime Soda', 4000, 5],
    ],
  },
];

// Schedule entries (single source of truth for events, sessions & approved room bookings)
const EVENTS = [
  // Concerts (Lib Lawns reserved from 18:00, stage show 21:00–24:00)
  {
    slug: 'dj-neon-monsoon',
    title: 'DJ Neon Monsoon',
    club: 'pearl-core',
    description: 'Day 1 headline concert on Library Lawns with house, synth-pop, and monsoon bass.',
    capacity: 3500,
    is_concert: true,
    billing_tier: 1,
    sessions: [{ venue: 'lib-lawns', day: 1, start: '18:00', end: '24:00', stageStart: '21:00', label: 'Concert (show 21:00–24:00)' }],
  },
  {
    slug: 'the-mirrorballs',
    title: 'The Mirrorballs',
    club: 'pearl-core',
    description: 'Day 2 live disco-funk ensemble bringing brass, glitter, and non-stop floor fillers.',
    capacity: 3500,
    is_concert: true,
    billing_tier: 2,
    sessions: [{ venue: 'lib-lawns', day: 2, start: '18:00', end: '24:00', stageStart: '21:00', label: 'Concert (show 21:00–24:00)' }],
  },
  {
    slug: 'headliner-tba',
    title: 'Headliner TBA',
    club: 'pearl-core',
    description: 'Day 3 grand finale — the biggest act of PEARL 2027 on Library Lawns.',
    capacity: 3500,
    is_concert: true,
    billing_tier: 3,
    sessions: [{ venue: 'lib-lawns', day: 3, start: '18:00', end: '24:00', stageStart: '21:00', label: 'Main Headliner (show 21:00–24:00)' }],
  },

  // Day 1
  {
    slug: 'prism-break',
    title: 'Prism Break',
    club: 'shades',
    description: 'Refractive painting, UV installation art, and collaborative prism murals.',
    capacity: 150,
    sessions: [{ venue: 'ltc-lobby', day: 1, start: '10:00', end: '13:00' }],
  },
  {
    slug: 'disco-deathmatch',
    title: 'Disco Deathmatch',
    club: 'esports',
    description: 'All-day LAN esports showdown with neon shoutcasting and finals on stage.',
    capacity: 160,
    is_team_event: true,
    max_team_size: 5,
    sessions: [{ venue: 'new-acad-north', day: 1, start: '10:00', end: '20:00' }],
  },
  {
    slug: 'ink-and-neon',
    title: 'Ink & Neon',
    club: 'elas',
    description: 'Flash fiction, blackout poetry, and glow-ink zine making.',
    capacity: 120,
    sessions: [{ venue: 'library', day: 1, start: '11:00', end: '14:00' }],
  },
  {
    slug: 'frequency-takeover',
    title: 'Frequency Takeover',
    club: 'music',
    description: 'Battle of the bands and original indie showcases at the Amphitheatre.',
    capacity: 600,
    is_team_event: true,
    max_team_size: 8,
    sessions: [{ venue: 'amphitheatre', day: 1, start: '16:00', end: '19:00' }],
  },
  {
    slug: 'shabd-ki-raat',
    title: 'Shabd Ki Raat',
    club: 'hindi-tarang',
    description: 'An evening of Hindi poetry, spoken word, and mehfil under warm lights.',
    capacity: 220,
    sessions: [{ venue: 'b-block', day: 1, start: '17:00', end: '20:00' }],
  },
  {
    slug: 'odyssey',
    title: 'Odyssey',
    club: 'lsd',
    co_organiser: 'AMP',
    description: 'Audio-visual projection journey across the Rocks with spatial sound design.',
    capacity: 450,
    sessions: [{ venue: 'rocks', day: 1, start: '18:00', end: '20:45' }],
  },

  // Day 2
  {
    slug: 'pixel-groove-jam',
    title: 'Pixel Groove Jam',
    club: 'designers-anonymous',
    description: 'Timed disco poster, motion loop, and UI remix sprint.',
    capacity: 120,
    is_team_event: true,
    max_team_size: 3,
    sessions: [{ venue: 'new-acad-south', day: 2, start: '10:00', end: '13:00' }],
  },
  {
    slug: 'lost-in-translation',
    title: 'Lost in Translation',
    club: 'safl',
    description: 'Multilingual trivia, dubbing chaos, and rapid translation relays.',
    capacity: 150,
    is_team_event: true,
    max_team_size: 4,
    sessions: [{ venue: 'b-block', day: 2, start: '11:00', end: '13:00' }],
  },
  {
    slug: 'chrome-couture',
    title: 'Chrome Couture',
    club: 'fashion',
    description: 'Metallic, reflective, and house-party runway showcase.',
    capacity: 700,
    is_team_event: true,
    max_team_size: 10,
    sessions: [{ venue: 'amphitheatre', day: 2, start: '11:00', end: '15:00' }],
  },
  {
    slug: 'velvet-riot',
    title: 'Velvet Riot',
    club: 'crimson-curtain',
    description: 'Original stage production by Crimson Curtain with live lighting cues.',
    capacity: 550,
    sessions: [{ venue: 'audi', day: 2, start: '14:00', end: '17:00' }],
  },
  {
    slug: 'raaga-after-dark',
    title: 'Raaga After Dark',
    club: 'swaranjali',
    description: 'Twilight Hindustani & Carnatic classical concert with ambient backing.',
    capacity: 650,
    sessions: [{ venue: 'amphitheatre', day: 2, start: '17:00', end: '20:00' }],
  },
  {
    slug: 'basement-rave',
    title: 'Basement Rave',
    club: 'lsd',
    description: 'High-energy indoor UV & laser rave. Small coupon entry fee payable via wallet QR.',
    capacity: 300,
    wallet_mode: 'entry_fee',
    entry_fee_paise: 10000, // ₹100 mock coupon entry fee
    sessions: [{ venue: 'new-acad-south', day: 2, start: '18:00', end: '20:45' }],
  },
  {
    slug: 'punchline-fever',
    title: 'Punchline Fever',
    club: 'comedy',
    description: 'Campus comedy night featuring headlining student comics and surprise guests.',
    capacity: 580,
    sessions: [{ venue: 'audi', day: 2, start: '19:00', end: '20:45', label: 'Comedy night' }],
  },

  // Day 3
  {
    slug: 'flavour-fever',
    title: 'Flavour Fever',
    club: 'gourmet',
    description: 'Mystery-box cook-off and plating showdown judged live.',
    capacity: 120,
    is_team_event: true,
    max_team_size: 3,
    sessions: [{ venue: 'ltc-lobby', day: 3, start: '11:00', end: '14:00' }],
  },
  {
    slug: 'plot-twist-papers',
    title: 'Plot Twist Papers',
    club: 'journal-club',
    description: 'Satirical headline sprint and investigative campus storytelling challenge.',
    capacity: 120,
    is_team_event: true,
    max_team_size: 2,
    sessions: [{ venue: 'library', day: 3, start: '11:00', end: '13:00' }],
  },
  {
    slug: 'green-screen-dreams',
    title: 'Green Screen Dreams',
    club: 'vfx',
    description: 'Shoot-and-composite VFX challenge with disco matte backdrops.',
    capacity: 140,
    is_team_event: true,
    max_team_size: 4,
    sessions: [{ venue: 'new-acad-south', day: 3, start: '14:00', end: '17:00' }],
  },
  {
    slug: 'neon-party',
    title: 'Neon Party',
    club: 'lsd',
    co_organiser: 'DoRA',
    co_host_club: 'dora',
    description: 'UV glow party at the Amphitheatre after the Day 3 concert — four 1-hour slots.',
    capacity: 600,
    sessions: [
      { venue: 'amphitheatre', day: 3, start: '24:00', end: '25:00', is_overnight: true, label: '12–1 AM', slot_capacity: 150 },
      { venue: 'amphitheatre', day: 3, start: '25:00', end: '26:00', is_overnight: true, label: '1–2 AM', slot_capacity: 150 },
      { venue: 'amphitheatre', day: 3, start: '26:00', end: '27:00', is_overnight: true, label: '2–3 AM', slot_capacity: 150 },
      { venue: 'amphitheatre', day: 3, start: '27:00', end: '28:00', is_overnight: true, label: '3–4 AM', slot_capacity: 150 },
    ],
  },

  // All days (Days 1, 2, 3)
  {
    slug: 'the-chill-room',
    title: 'The Chill Room',
    club: 'mhsg',
    description: 'A calm, sensory-friendly lounge with journaling, tea, and quiet games all 3 days.',
    capacity: 150,
    sessions: [
      { venue: 'rocks', day: 1, start: '10:00', end: '17:00', label: 'Day 1 lounge' },
      { venue: 'rocks', day: 2, start: '10:00', end: '17:00', label: 'Day 2 lounge' },
      { venue: 'rocks', day: 3, start: '10:00', end: '17:00', label: 'Day 3 lounge' },
    ],
  },
  {
    slug: 'casino-rooms',
    title: 'Casino Rooms',
    club: 'dora',
    description: 'Disco blackjack & roulette with play coupons only — strictly NO cash-out.',
    capacity: 120,
    wallet_mode: 'play_coupons_no_cashout',
    entry_fee_paise: 5000, // ₹50 per play-chip pack via wallet QR
    sessions: [
      { venue: 'd-block-casino', day: 1, start: '10:00', end: '24:00', label: 'Day 1 — Play coupons only' },
      { venue: 'd-block-casino', day: 2, start: '10:00', end: '24:00', label: 'Day 2 — Play coupons only' },
      { venue: 'd-block-casino', day: 3, start: '10:00', end: '24:00', label: 'Day 3 — Play coupons only' },
    ],
  },
  {
    slug: 'escape-room',
    title: 'Escape Room',
    club: 'dora',
    description: 'Beat the clock inside a disco-vault mystery puzzle room.',
    capacity: 40,
    is_team_event: true,
    max_team_size: 5,
    sessions: [
      { venue: 'd-block-escape', day: 1, start: '10:00', end: '24:00', label: 'Day 1 slots' },
      { venue: 'd-block-escape', day: 2, start: '10:00', end: '24:00', label: 'Day 2 slots' },
      { venue: 'd-block-escape', day: 3, start: '10:00', end: '24:00', label: 'Day 3 slots' },
    ],
  },
  {
    slug: 'tattoo-stall',
    title: 'Tattoo Stall',
    club: 'dora',
    description: 'Temporary metallic, UV, and house-party disco tattoos.',
    capacity: 60,
    sessions: [
      { venue: 'd-block-tattoo', day: 1, start: '10:00', end: '24:00', label: 'Day 1 open' },
      { venue: 'd-block-tattoo', day: 2, start: '10:00', end: '24:00', label: 'Day 2 open' },
      { venue: 'd-block-tattoo', day: 3, start: '10:00', end: '24:00', label: 'Day 3 open' },
    ],
  },

  // Overnight (stored with true cross-midnight instants, shown once under starting day)
  {
    slug: 'floor-is-lava-cypher',
    title: 'Floor Is Lava Cypher',
    club: 'cypher',
    description: 'Overnight freestyle dance cypher from Day 1 midnight until sunrise.',
    capacity: 300,
    sessions: [{ venue: 'ltc-lobby', day: 1, start: '24:00', end: '30:00', is_overnight: true, label: 'Overnight (D1 24:00 – D2 06:00)' }],
  },
  {
    slug: 'mirrorball-mindgames',
    title: 'Mirrorball Mindgames',
    club: 'quiz',
    description: 'Overnight all-nighter quiz marathon in D Block Quiz Hall.',
    capacity: 180,
    is_team_event: true,
    max_team_size: 3,
    sessions: [{ venue: 'd-block-quiz', day: 2, start: '24:00', end: '30:00', is_overnight: true, label: 'Overnight (D2 24:00 – D3 06:00)' }],
  },
];

async function seed() {
  const demoPasswordHash = await bcrypt.hash('pearl2027', 10);

  await withTransaction(async (client) => {
    // 1. Fest settings (22–24 Jan 2027, demo_mode ON so payments & check-ins work anytime)
    await client.query(`
      INSERT INTO fest_settings (id, fest_name, day1_date, day2_date, day3_date, timezone, demo_mode)
      VALUES (1, 'PEARL', '2027-01-22', '2027-01-23', '2027-01-24', 'Asia/Kolkata', TRUE)
      ON CONFLICT (id) DO NOTHING
    `);

    // 2. Clubs
    const clubIds = {};
    for (const [slug, name, category, description] of CLUBS) {
      const res = await client.query(
        `INSERT INTO clubs (slug, name, category, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, category = EXCLUDED.category, description = EXCLUDED.description
         RETURNING id`,
        [slug, name, category, description]
      );
      clubIds[slug] = res.rows[0].id;
    }

    // 3. Demo users (fake seed data only — password for all demo users: pearl2027)
    const demoUsers = [
      { name: 'Admin Demo', email: 'admin@pearl.demo', role: 'admin', college: 'BITS Pilani Hyderabad' },
      { name: 'Riya Sharma (Attendee)', email: 'attendee@pearl.demo', role: 'attendee', bits_id: '2025A7PS0001H', phone: '9000000001', college: 'BITS Pilani Hyderabad' },
      { name: 'Arjun Nair (LSD Club)', email: 'club@pearl.demo', role: 'club', club_id: clubIds.lsd, college: 'BITS Pilani Hyderabad' },
      { name: 'Meera Iyer (DoRA Club)', email: 'dora@pearl.demo', role: 'club', club_id: clubIds.dora, college: 'BITS Pilani Hyderabad' },
      { name: 'Kabir Verma (Cypher)', email: 'cypher@pearl.demo', role: 'club', club_id: clubIds.cypher, college: 'BITS Pilani Hyderabad' },
      { name: 'Mirrorball Momos Vendor', email: 'vendor@pearl.demo', role: 'vendor', college: 'Campus Food Partner' },
      { name: 'Disco Dosa Vendor', email: 'vendor2@pearl.demo', role: 'vendor', college: 'Campus Food Partner' },
      { name: 'Biryani Boogie Vendor', email: 'vendor3@pearl.demo', role: 'vendor', college: 'Campus Food Partner' },
      { name: 'Chaat Fever Vendor', email: 'vendor4@pearl.demo', role: 'vendor', college: 'Campus Food Partner' },
      { name: 'Groovy Grills Vendor', email: 'vendor5@pearl.demo', role: 'vendor', college: 'Campus Food Partner' },
      { name: 'Neon Shakes Vendor', email: 'vendor6@pearl.demo', role: 'vendor', college: 'Campus Food Partner' },
    ];

    const userIds = {};
    for (const u of demoUsers) {
      const res = await client.query(
        `INSERT INTO users (name, email, password_hash, role, bits_id, phone, college, club_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, club_id = EXCLUDED.club_id
         RETURNING id`,
        [u.name, u.email, demoPasswordHash, u.role, u.bits_id || null, u.phone || null, u.college || null, u.club_id || null]
      );
      userIds[u.email] = res.rows[0].id;
    }

    // Seed wallet for demo attendee with ₹500 mock balance (idempotent)
    const attendeeId = userIds['attendee@pearl.demo'];
    await client.query(
      `INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING`,
      [attendeeId]
    );
    await client.query(
      `INSERT INTO casino_chip_balances (user_id, chip_balance) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING`,
      [attendeeId]
    );
    const seedTopupKey = 'seed-topup-attendee-demo-v1';
    const existingTopup = await client.query(
      'SELECT 1 FROM wallet_ledger WHERE idempotency_key = $1',
      [seedTopupKey]
    );
    if (existingTopup.rowCount === 0) {
      await client.query(
        `UPDATE wallets SET balance_paise = balance_paise + 50000, updated_at = NOW() WHERE user_id = $1`,
        [attendeeId]
      );
      await client.query(
        `INSERT INTO wallet_ledger
           (wallet_user_id, entry_type, target_type, amount_paise, balance_after, idempotency_key, actor_user_id, note)
         SELECT $1, 'topup', 'topup', 50000, balance_paise, $2, $1, 'Seed mock top-up (₹500)'
         FROM wallets WHERE user_id = $1`,
        [attendeeId, seedTopupKey]
      );
    }

    // 4. Venues (parents first, then sub-rooms)
    const venueIds = {};
    for (const v of VENUES.filter((x) => !x.parent)) {
      const res = await client.query(
        `INSERT INTO venues (slug, name, svg_group_id, capacity, is_bookable, is_landmark)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, svg_group_id = EXCLUDED.svg_group_id,
           capacity = EXCLUDED.capacity, is_bookable = EXCLUDED.is_bookable, is_landmark = EXCLUDED.is_landmark
         RETURNING id`,
        [v.slug, v.name, v.svg_group_id, v.capacity, v.is_bookable, Boolean(v.is_landmark)]
      );
      venueIds[v.slug] = res.rows[0].id;
    }
    for (const v of VENUES.filter((x) => x.parent)) {
      const res = await client.query(
        `INSERT INTO venues (slug, name, svg_group_id, parent_venue_id, capacity, is_bookable, is_landmark)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, svg_group_id = EXCLUDED.svg_group_id,
           parent_venue_id = EXCLUDED.parent_venue_id, capacity = EXCLUDED.capacity, is_bookable = EXCLUDED.is_bookable
         RETURNING id`,
        [v.slug, v.name, v.svg_group_id, venueIds[v.parent], v.capacity, v.is_bookable]
      );
      venueIds[v.slug] = res.rows[0].id;
    }

    // 5. Food stalls & menu items
    for (const s of STALLS) {
      const stallRes = await client.query(
        `INSERT INTO stalls (svg_group_id, name, vendor_user_id, description, is_open)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (svg_group_id) DO UPDATE SET name = EXCLUDED.name, vendor_user_id = EXCLUDED.vendor_user_id, description = EXCLUDED.description
         RETURNING id`,
        [s.svg_group_id, s.name, userIds[s.vendorEmail], s.description]
      );
      const stallId = stallRes.rows[0].id;
      for (let i = 0; i < s.items.length; i += 1) {
        const [itemName, pricePaise, waitMin] = s.items[i];
        await client.query(
          `INSERT INTO menu_items (stall_id, name, price_paise, is_available, sort_order, estimated_wait_min, wait_updated_at)
           VALUES ($1, $2, $3, TRUE, $4, $5, NOW())
           ON CONFLICT (stall_id, name) DO UPDATE SET
             price_paise = EXCLUDED.price_paise,
             sort_order = EXCLUDED.sort_order,
             estimated_wait_min = COALESCE(menu_items.estimated_wait_min, EXCLUDED.estimated_wait_min),
             wait_updated_at = COALESCE(menu_items.wait_updated_at, NOW())`,
          [stallId, itemName, pricePaise, i + 1, waitMin]
        );
      }
    }

const FEATURED_EVENT_SLUGS = new Set([
  'punchline-fever',
  'neon-party',
  'odyssey',
  'basement-rave',
  'floor-is-lava-cypher',
  'mirrorball-mindgames',
  'casino-rooms',
  'escape-room',
]);

    // 6. Events, approved room bookings & sessions (skip duplicating sessions on re-seed)
    const adminId = userIds['admin@pearl.demo'];
    const eventIds = {};
    for (const ev of EVENTS) {
      const evRes = await client.query(
        `INSERT INTO events
           (slug, title, club_id, co_organiser, co_host_club_id, description, poster_url, is_team_event, max_team_size,
            capacity, wallet_mode, entry_fee_paise, is_concert, billing_tier, is_featured, is_published)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, TRUE)
         ON CONFLICT (slug) DO UPDATE SET
           title = EXCLUDED.title,
           co_organiser = EXCLUDED.co_organiser,
           co_host_club_id = EXCLUDED.co_host_club_id,
           description = EXCLUDED.description,
           poster_url = EXCLUDED.poster_url,
           capacity = EXCLUDED.capacity,
           wallet_mode = EXCLUDED.wallet_mode,
           entry_fee_paise = EXCLUDED.entry_fee_paise,
           is_concert = EXCLUDED.is_concert,
           billing_tier = EXCLUDED.billing_tier
         RETURNING id`,
        [
          ev.slug,
          ev.title,
          clubIds[ev.club],
          ev.co_organiser || null,
          ev.co_host_club ? clubIds[ev.co_host_club] : null,
          ev.description,
          `/posters/${ev.slug}.svg`,
          Boolean(ev.is_team_event),
          ev.max_team_size || null,
          ev.capacity,
          ev.wallet_mode || 'free',
          ev.entry_fee_paise || 0,
          Boolean(ev.is_concert),
          ev.billing_tier || 0,
          FEATURED_EVENT_SLUGS.has(ev.slug),
        ]
      );
      const eventId = evRes.rows[0].id;
      eventIds[ev.slug] = eventId;

      const existingSessions = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM event_sessions WHERE event_id = $1',
        [eventId]
      );
      if (existingSessions.rows[0].cnt > 0) continue;

      for (const sess of ev.sessions) {
        const startsAt = ist(sess.day, sess.start);
        const endsAt = ist(sess.day, sess.end);
        const stageStartsAt = sess.stageStart ? ist(sess.day, sess.stageStart) : null;
        const venueId = venueIds[sess.venue];

        // Reserve the venue via an approved room_booking so the Postgres EXCLUDE constraint enforces the schedule!
        const bookingRes = await client.query(
          `INSERT INTO room_bookings
             (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements,
              status, reviewed_by, review_note, reviewed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'approved', $2, '', NOW())
           RETURNING id`,
          [
            venueId,
            adminId,
            clubIds[ev.club],
            ev.title,
            startsAt,
            endsAt,
            ev.capacity,
            sess.label || 'Standard fest setup',
          ]
        );

        await client.query(
          `INSERT INTO event_sessions
             (event_id, venue_id, booking_id, display_day, starts_at, ends_at, stage_starts_at, is_overnight, label, slot_capacity)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            eventId,
            venueId,
            bookingRes.rows[0].id,
            sess.day,
            startsAt,
            endsAt,
            stageStartsAt,
            Boolean(sess.is_overnight),
            sess.label || '',
            sess.slot_capacity || null,
          ]
        );
      }
    }

    // 7. Sample pending booking request (so admin queue isn't empty)
    const pendingExists = await client.query(
      "SELECT 1 FROM room_bookings WHERE purpose = 'LSD After-Party Soundcheck'"
    );
    if (pendingExists.rowCount === 0) {
      await client.query(
        `INSERT INTO room_bookings
           (venue_id, requested_by, club_id, purpose, starts_at, ends_at, headcount, requirements, status)
         VALUES ($1, $2, $3, 'LSD After-Party Soundcheck', $4, $5, 40, 'Extra subwoofer + haze machine', 'pending')`,
        [venueIds['new-acad-south'], userIds['club@pearl.demo'], clubIds.lsd, ist(2, '15:00'), ist(2, '17:00')]
      );
    }

    // 8. Sample guest/performer (fake seed data)
    const guestExists = await client.query(
      "SELECT 1 FROM guests WHERE email = 'neon.monsoon@example.invalid'"
    );
    if (guestExists.rowCount === 0) {
      const inviteHash = crypto.createHash('sha256').update('demo-guest-invite-token-1').digest('hex');
      await client.query(
        `INSERT INTO guests
           (full_name, role_label, email, phone, organisation, invite_token_hash, invite_status,
            arrival_at, departure_at, accommodation, transport_notes, rider_notes, assigned_event_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'accepted', $7, $8, $9, $10, $11, $12)`,
        [
          'Aanya Rao (DJ Neon Monsoon)',
          'Day 1 Concert Performer',
          'neon.monsoon@example.invalid',
          '9000000099',
          'Monsoon Audio Collective (Demo)',
          inviteHash,
          ist(1, '14:00'),
          ist(2, '09:00'),
          'Guest House Room 204',
          'Campus shuttle from RGIA Airport',
          '2x CDJ-3000, 1x DJM-900NXS2, green room water',
          eventIds['dj-neon-monsoon'],
        ]
      );
    }

    // 9. Sample announcements
    const annExists = await client.query('SELECT COUNT(*)::int AS cnt FROM announcements');
    if (annExists.rows[0].cnt === 0) {
      await client.query(
        `INSERT INTO announcements (title, body, severity, venue_id, created_by)
         VALUES
           ('Welcome to PEARL 2027!', 'Check the 3-day schedule (22–24 Jan 2027) and top up your mock coupon wallet before hitting the food stalls.', 'highlight', $1, $2),
           ('Lib Lawns Concert Notice', 'Lawns close for soundcheck from 18:00 each evening. Concert gates open before 21:00.', 'info', $3, $2),
           ('Casino Rooms Reminder', 'DoRA Casino Rooms in D Block accept play coupons only — strictly no cash-out.', 'alert', $4, $2)`,
        [venueIds.gate, adminId, venueIds['lib-lawns'], venueIds['d-block-casino']]
      );
    }

    // 10. G Block Department Help Desk (fake contacts only; DoRA & LSD link to existing clubs)
    //     SUC (office bearers), CRC (5 members), and EC (3 members) do NOT have StuCCANs.
    //     Every Help Desk department without a club login gets a demo department account (role='club', pw: pearl2027).
    const deptLogins = [
      ['AnD', 'dept-and', 'Arts & Deco', 'and@pearl.demo', 'AnD Dept Desk'],
      ['Controlz', 'dept-controlz', 'Controlz', 'controlz@pearl.demo', 'Controlz Dept Desk'],
      ['CRC', 'dept-crc', 'Corroboration and Review Committee', 'crc@pearl.demo', 'CRC Desk'],
      ['DePP', 'dept-depp', 'Dept of Publicity & PR', 'depp@pearl.demo', 'DePP Dept Desk'],
      ['DoPE', 'dept-dope', 'Dept of Professional Events', 'dope@pearl.demo', 'DoPE Dept Desk'],
      ['DoPY', 'dept-dopy', 'Dept of Photography', 'dopy@pearl.demo', 'DoPY Dept Desk'],
      ['DoSH', 'dept-dosh', 'Dept of Sponsorship & Hospitality', 'dosh@pearl.demo', 'DoSH Dept Desk'],
      ['DoTA', 'dept-dota', 'Dept of Technical Arts', 'dota@pearl.demo', 'DoTA Dept Desk'],
      ['DoVE', 'dept-dove', 'Dept of Visual Effects', 'dove@pearl.demo', 'DoVE Dept Desk'],
      ['EC', 'dept-ec', 'Election Commission', 'ec@pearl.demo', 'EC Desk'],
      ['SUC', 'dept-suc', 'Students Union Council', 'suc@pearl.demo', 'SUC Desk'],
    ];

    const deptClubIds = {};
    for (const [code, slug, fullName, email, userName] of deptLogins) {
      const cRes = await client.query(
        `INSERT INTO clubs (slug, name, category, description)
         VALUES ($1, $2, 'Department', $3)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, category = 'Department'
         RETURNING id`,
        [slug, code, fullName]
      );
      const deptClubId = cRes.rows[0].id;
      deptClubIds[code] = deptClubId;
      await client.query(
        `INSERT INTO users (name, email, password_hash, role, college, club_id)
         VALUES ($1, $2, $3, 'club', 'BITS Pilani Hyderabad', $4)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = 'club', club_id = EXCLUDED.club_id`,
        [userName, email, demoPasswordHash, deptClubId]
      );
    }

    const helpDeskSeed = [
      ['AnD', 'Arts & Deco', deptClubIds.AnD, 'G-101', 'Demo StuCCAN (AnD)', '+91 00000 00101', 'StuCCAN Contact', []],
      ['DoSH', 'Dept of Sponsorship & Hospitality', deptClubIds.DoSH, 'G-102', 'Demo StuCCAN (DoSH)', '+91 00000 00102', 'StuCCAN Contact', []],
      ['DoTA', 'Dept of Technical Arts', deptClubIds.DoTA, 'G-103', 'Demo StuCCAN (DoTA)', '+91 00000 00103', 'StuCCAN Contact', []],
      ['DoRA', 'Dept of Recreational Arts', clubIds.dora, 'G-104', 'Demo StuCCAN (DoRA)', '+91 00000 00104', 'StuCCAN Contact', []],
      ['LSD', 'Light & Sound Dept', clubIds.lsd, 'G-105', 'Demo StuCCAN (LSD)', '+91 00000 00105', 'StuCCAN Contact', []],
      ['DePP', 'Dept of Publicity & PR', deptClubIds.DePP, 'G-106', 'Demo StuCCAN (DePP)', '+91 00000 00106', 'StuCCAN Contact', []],
      ['Controlz', 'Controlz', deptClubIds.Controlz, 'G-107', 'Demo StuCCAN (Controlz)', '+91 00000 00107', 'StuCCAN Contact', []],
      ['DoPY', 'Dept of Photography', deptClubIds.DoPY, 'G-108', 'Demo StuCCAN (DoPY)', '+91 00000 00108', 'StuCCAN Contact', []],
      ['DoVE', 'Dept of Visual Effects', deptClubIds.DoVE, 'G-109', 'Demo StuCCAN (DoVE)', '+91 00000 00109', 'StuCCAN Contact', []],
      ['DoPE', 'Dept of Professional Events', deptClubIds.DoPE, 'G-110', 'Demo StuCCAN (DoPE)', '+91 00000 00110', 'StuCCAN Contact', []],
      [
        'CRC',
        'Corroboration and Review Committee',
        deptClubIds.CRC,
        'G-111',
        '',
        '',
        'Committee Members (5)',
        [
          { role: 'Member 1', name: 'Demo Member 1 (CRC)', phone: '+91 00000 00121' },
          { role: 'Member 2', name: 'Demo Member 2 (CRC)', phone: '+91 00000 00122' },
          { role: 'Member 3', name: 'Demo Member 3 (CRC)', phone: '+91 00000 00123' },
          { role: 'Member 4', name: 'Demo Member 4 (CRC)', phone: '+91 00000 00124' },
          { role: 'Member 5', name: 'Demo Member 5 (CRC)', phone: '+91 00000 00125' },
        ],
      ],
      [
        'EC',
        'Election Commission',
        deptClubIds.EC,
        'G-112',
        '',
        '',
        'Commission Members (3)',
        [
          { role: 'Member 1', name: 'Demo Member 1 (EC)', phone: '+91 00000 00131' },
          { role: 'Member 2', name: 'Demo Member 2 (EC)', phone: '+91 00000 00132' },
          { role: 'Member 3', name: 'Demo Member 3 (EC)', phone: '+91 00000 00133' },
        ],
      ],
      [
        'SUC',
        'Students Union Council',
        deptClubIds.SUC,
        'G-113',
        '',
        '',
        'Office Bearers',
        [
          { role: 'President', name: 'Demo President (SUC)', phone: '+91 00000 00113' },
          { role: 'General Secretary (Gen Sec)', name: 'Demo Gen Sec (SUC)', phone: '+91 00000 00114' },
          { role: 'Cultural Secretary (Male)', name: 'Demo Cultural Sec M (SUC)', phone: '+91 00000 00115' },
          { role: 'Cultural Secretary (Female)', name: 'Demo Cultural Sec F (SUC)', phone: '+91 00000 00116' },
        ],
      ],
    ];

    for (const [code, fullName, clubId, room, stuccanName, stuccanPhone, contactLabel, contacts] of helpDeskSeed) {
      await client.query(
        `INSERT INTO department_help_desks
           (code, full_name, club_id, g_block_room, stuccan_name, stuccan_phone,
            contact_label, contacts, is_shared_room, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, FALSE, $9)
         ON CONFLICT (code) DO UPDATE
           SET club_id = COALESCE(department_help_desks.club_id, EXCLUDED.club_id)`,
        [code, fullName, clubId, room, stuccanName, stuccanPhone, contactLabel, JSON.stringify(contacts), adminId]
      );
    }

    // 11. Internal Complaints Committee (ICC-BPHC) demo contacts (plain text only, labelled "Demo contact, not real")
    const iccSeed = [
      [1, 'Demo Member One', 'icc.member1@example.com', '+91 00000 00201'],
      [2, 'Demo Member Two', 'icc.member2@example.com', '+91 00000 00202'],
      [3, 'Demo Member Three', 'icc.member3@example.com', '+91 00000 00203'],
      [4, 'Demo Member Four', 'icc.member4@example.com', '+91 00000 00204'],
    ];
    for (const [sortOrder, fullName, email, phone] of iccSeed) {
      await client.query(
        `INSERT INTO icc_members (sort_order, full_name, email, phone, is_demo, updated_by)
         VALUES ($1, $2, $3, $4, TRUE, $5)
         ON CONFLICT (sort_order) DO NOTHING`,
        [sortOrder, fullName, email, phone, adminId]
      );
    }
  });

  console.log('[seed] complete! Demo logins (password: pearl2027):');
  console.log('  admin:    admin@pearl.demo');
  console.log('  attendee: attendee@pearl.demo (₹500 mock wallet seeded)');
  console.log('  club:     club@pearl.demo (LSD), dora@pearl.demo (DoRA), cypher@pearl.demo (Cypher)');
  console.log('  depts:    and/controlz/crc/depp/dope/dopy/dosh/dota/dove/ec/suc@pearl.demo');
  console.log('  vendor:   vendor@pearl.demo … vendor6@pearl.demo (stalls 1–6)');
  await pool.end();
}

seed().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});
