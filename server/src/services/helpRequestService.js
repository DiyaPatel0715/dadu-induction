import { query } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';
import { liveBus } from './eventBus.js';

export const PROBLEM_CATEGORIES = [
  { key: 'av_sound', label: 'Sound / mic / AV issue', departmentCode: 'LSD' },
  { key: 'lights_power', label: 'Lights / power issue', departmentCode: 'LSD' },
  { key: 'crowd_safety', label: 'Crowd / safety concern', departmentCode: 'Controlz' },
  { key: 'stage_ops', label: 'Stage / setup help', departmentCode: 'DoTA' },
  { key: 'tickets_entry', label: 'Entry / pass issue', departmentCode: 'DoSH' },
  { key: 'cleanliness_water', label: 'Cleanliness / water', departmentCode: 'DoPE' },
  { key: 'lost_found', label: 'Lost & found / directions', departmentCode: 'CRC' },
  { key: 'other', label: 'Something else', departmentCode: 'SUC' },
];

const BLOCKED_ICC_CATEGORIES = new Set([
  'icc',
  'harassment',
  'sexual_harassment',
  'sexual-harassment',
  'abuse',
  'assault',
]);

const HARASSMENT_KEYWORD_RE = /\b(sexual\s*harass|harass(ment|ed|ing)?|molest(ation|ed|ing)?|grope(d|ing)?|sexual\s*assault|rape|icc)\b/i;

function assertNotHarassmentReport(category, text) {
  const catNorm = String(category || '').trim().toLowerCase();
  if (BLOCKED_ICC_CATEGORIES.has(catNorm) || HARASSMENT_KEYWORD_RE.test(String(text || ''))) {
    throw new HttpError(
      400,
      'Harassment complaints are confidential and cannot enter the campus Help Desk queue. Please use the Internal Complaints Committee (ICC-BPHC) contacts instead, or call 112 in immediate danger.',
      'USE_ICC_CHANNEL'
    );
  }
}

export async function listIccMembers() {
  const res = await query(
    `SELECT id, sort_order, full_name, email, phone, is_demo, updated_at
     FROM icc_members
     ORDER BY sort_order ASC`
  );
  return res.rows;
}

export async function updateIccMember(id, { fullName, email, phone, isDemo }, adminUserId) {
  const existing = await query('SELECT * FROM icc_members WHERE id = $1', [id]);
  if (existing.rowCount === 0) {
    throw new HttpError(404, 'ICC member not found.', 'ICC_MEMBER_NOT_FOUND');
  }
  const row = existing.rows[0];
  const res = await query(
    `UPDATE icc_members
     SET full_name = $1,
         email = $2,
         phone = $3,
         is_demo = $4,
         updated_by = $5,
         updated_at = NOW()
     WHERE id = $6
     RETURNING id, sort_order, full_name, email, phone, is_demo, updated_at`,
    [
      fullName !== undefined ? fullName.trim() : row.full_name,
      email !== undefined ? email.trim() : row.email,
      phone !== undefined ? phone.trim() : row.phone,
      isDemo !== undefined ? Boolean(isDemo) : row.is_demo,
      adminUserId || null,
      id,
    ]
  );
  return res.rows[0];
}

export async function getHelpRequestOptions() {
  const [venuesRes, iccMembers] = await Promise.all([
    query(`SELECT id, name, svg_group_id FROM venues WHERE is_active = TRUE ORDER BY name ASC`),
    listIccMembers(),
  ]);
  return {
    venues: venuesRes.rows,
    categories: PROBLEM_CATEGORIES.map(({ key, label }) => ({ key, label })),
    iccMembers,
  };
}

/** Options for clubs/departments asking another department (never returns private StuCCAN phone numbers). */
export async function getClubHelpRequestOptions(actor) {
  const [venuesRes, deptsRes] = await Promise.all([
    query(`SELECT id, name, svg_group_id FROM venues WHERE is_active = TRUE ORDER BY name ASC`),
    query(
      `SELECT id, code, full_name, g_block_room, club_id
       FROM department_help_desks
       ORDER BY code ASC`
    ),
  ]);
  return {
    venues: venuesRes.rows,
    departments: deptsRes.rows.map((d) => ({
      id: d.id,
      code: d.code,
      full_name: d.full_name,
      g_block_room: d.g_block_room,
      is_own: Boolean(actor?.club_id && d.club_id === actor.club_id),
    })),
  };
}

/**
 * Routes an attendee "I need help" report to the matching Help Desk department.
 * Departments without a linked club login are clearly flagged as handledByAdmin.
 * Harassment complaints are strictly rejected before insert so clubs never see them.
 */
export async function createHelpRequest({
  venueId,
  problemCategory,
  description = '',
  reporterName = 'Attendee',
  reporterUserId = null,
}) {
  assertNotHarassmentReport(problemCategory, description);

  const cat = PROBLEM_CATEGORIES.find((c) => c.key === problemCategory);
  if (!cat) {
    throw new HttpError(400, 'Please pick a problem type.', 'INVALID_CATEGORY');
  }

  let venueName = 'Campus';
  if (venueId) {
    const vRes = await query('SELECT name FROM venues WHERE id = $1', [venueId]);
    if (vRes.rowCount === 0) throw new HttpError(404, 'Venue not found.', 'VENUE_NOT_FOUND');
    venueName = vRes.rows[0].name;
  }

  let deptRes = await query(
    'SELECT id, code, full_name, g_block_room, club_id FROM department_help_desks WHERE code = $1 LIMIT 1',
    [cat.departmentCode]
  );
  if (deptRes.rowCount === 0) {
    deptRes = await query(
      `SELECT id, code, full_name, g_block_room, club_id FROM department_help_desks ORDER BY (code = 'SUC') DESC, code ASC LIMIT 1`
    );
  }
  const dept = deptRes.rows[0] || null;
  const deptCode = dept?.code || cat.departmentCode;
  const handledByAdmin = !dept?.club_id;

  const ins = await query(
    `INSERT INTO help_requests
       (venue_id, problem_category, department_id, department_code, description, reporter_name, reporter_user_id,
        sender_club_id, sender_label, is_inter_department, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, '', FALSE, 'open')
     RETURNING id, department_code, problem_category, status, created_at`,
    [
      venueId || null,
      cat.key,
      dept?.id || null,
      deptCode,
      description.trim(),
      (reporterName || 'Attendee').trim().slice(0, 80),
      reporterUserId || null,
    ]
  );

  liveBus.emit('live', { type: 'help_request', departmentId: dept?.id || null });

  return {
    request: ins.rows[0],
    routedTo: {
      code: deptCode,
      fullName: dept?.full_name || deptCode,
      gBlockRoom: dept?.g_block_room || 'G Block Help Desk',
      venueName,
      problemLabel: cat.label,
      handledByAdmin,
    },
  };
}

/** Club or department sends a help request to ANOTHER Help Desk department. */
export async function createInterDepartmentHelpRequest({
  actor,
  targetDepartmentId,
  venueId = null,
  message = '',
}) {
  assertNotHarassmentReport('dept_request', message);
  const cleanMessage = String(message || '').trim();
  if (!cleanMessage) {
    throw new HttpError(400, 'Please add a short message explaining what you need.', 'MESSAGE_REQUIRED');
  }

  const deptRes = await query(
    `SELECT id, code, full_name, g_block_room, club_id FROM department_help_desks WHERE id = $1`,
    [targetDepartmentId]
  );
  if (deptRes.rowCount === 0) {
    throw new HttpError(404, 'Department not found.', 'DEPARTMENT_NOT_FOUND');
  }
  const dept = deptRes.rows[0];

  if (actor?.club_id && dept.club_id === actor.club_id) {
    throw new HttpError(400, 'Choose another department to ask for help.', 'CANNOT_ASK_OWN_DEPT');
  }

  let venueName = 'Campus';
  if (venueId) {
    const vRes = await query('SELECT name FROM venues WHERE id = $1', [venueId]);
    if (vRes.rowCount === 0) throw new HttpError(404, 'Venue not found.', 'VENUE_NOT_FOUND');
    venueName = vRes.rows[0].name;
  }

  let senderLabel = actor?.name || 'Club';
  if (actor?.club_id) {
    const clubRes = await query('SELECT name FROM clubs WHERE id = $1', [actor.club_id]);
    if (clubRes.rowCount > 0) senderLabel = clubRes.rows[0].name;
  }

  const ins = await query(
    `INSERT INTO help_requests
       (venue_id, problem_category, department_id, department_code, description, reporter_name, reporter_user_id,
        sender_club_id, sender_label, is_inter_department, status)
     VALUES ($1, 'dept_request', $2, $3, $4, $5, $6, $7, $8, TRUE, 'open')
     RETURNING id, department_code, problem_category, description, status, sender_club_id, sender_label, is_inter_department, created_at`,
    [
      venueId || null,
      dept.id,
      dept.code,
      cleanMessage.slice(0, 400),
      senderLabel.slice(0, 80),
      actor?.id || null,
      actor?.club_id || null,
      senderLabel.slice(0, 80),
    ]
  );

  liveBus.emit('live', { type: 'help_request', departmentId: dept.id });

  return {
    request: {
      ...ins.rows[0],
      venue_name: venueName,
      department_name: dept.full_name || dept.code,
      g_block_room: dept.g_block_room || 'G Block Help Desk',
    },
    routedTo: {
      code: dept.code,
      fullName: dept.full_name || dept.code,
      gBlockRoom: dept.g_block_room || 'G Block Help Desk',
      venueName,
      problemLabel: 'Department request',
      handledByAdmin: !dept.club_id,
    },
  };
}

/** Admin sees ALL help requests; a club/department sees ONLY requests routed to its own linked department. */
export async function listHelpRequests(actor = null) {
  if (actor && actor.role !== 'admin') {
    if (!actor.club_id) return [];
    const res = await query(
      `SELECT h.id, h.problem_category, h.department_code, h.description,
              h.reporter_name, h.sender_club_id, h.sender_label, h.is_inter_department,
              h.status, h.created_at, h.updated_at,
              v.name AS venue_name,
              d.full_name AS department_name, d.g_block_room,
              (d.club_id IS NULL) AS handled_by_admin
       FROM help_requests h
       JOIN department_help_desks d ON d.id = h.department_id
       LEFT JOIN venues v ON v.id = h.venue_id
       WHERE d.club_id = $1
       ORDER BY (h.status = 'open') DESC, (h.status = 'acknowledged') DESC, h.created_at DESC
       LIMIT 60`,
      [actor.club_id]
    );
    return res.rows;
  }

  const res = await query(`
    SELECT h.id, h.problem_category, h.department_code, h.description,
           h.reporter_name, h.sender_club_id, h.sender_label, h.is_inter_department,
           h.status, h.created_at, h.updated_at,
           v.name AS venue_name,
           d.full_name AS department_name, d.g_block_room,
           (d.club_id IS NULL) AS handled_by_admin
    FROM help_requests h
    LEFT JOIN venues v ON v.id = h.venue_id
    LEFT JOIN department_help_desks d ON d.id = h.department_id
    ORDER BY (h.status = 'open') DESC, (h.status = 'acknowledged') DESC, h.created_at DESC
    LIMIT 60
  `);
  return res.rows;
}

/** Requests sent BY this club/department to other departments, with live status. */
export async function listSentHelpRequests(actor) {
  if (!actor?.club_id) return [];
  const res = await query(
    `SELECT h.id, h.problem_category, h.department_code, h.description,
            h.status, h.created_at, h.updated_at,
            v.name AS venue_name,
            d.full_name AS department_name, d.g_block_room,
            (d.club_id IS NULL) AS handled_by_admin
     FROM help_requests h
     LEFT JOIN venues v ON v.id = h.venue_id
     LEFT JOIN department_help_desks d ON d.id = h.department_id
     WHERE h.sender_club_id = $1
     ORDER BY h.created_at DESC
     LIMIT 40`,
    [actor.club_id]
  );
  return res.rows;
}

/** Fast live counts of open & active (open + acknowledged) requests scoped to actor. */
export async function getHelpRequestCounts(actor = null) {
  if (actor && actor.role !== 'admin') {
    if (!actor.club_id) return { open: 0, active: 0 };
    const res = await query(
      `SELECT
         COUNT(*) FILTER (WHERE h.status = 'open')::int AS open,
         COUNT(*) FILTER (WHERE h.status IN ('open', 'acknowledged'))::int AS active
       FROM help_requests h
       JOIN department_help_desks d ON d.id = h.department_id
       WHERE d.club_id = $1`,
      [actor.club_id]
    );
    return res.rows[0];
  }
  const res = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'open')::int AS open,
       COUNT(*) FILTER (WHERE status IN ('open', 'acknowledged'))::int AS active
     FROM help_requests`
  );
  return res.rows[0];
}

export async function updateHelpRequestStatus(id, status, actor = null) {
  if (!['open', 'acknowledged', 'resolved'].includes(status)) {
    throw new HttpError(400, 'Choose open, acknowledged, or resolved.', 'INVALID_STATUS');
  }
  const existing = await query(
    `SELECT h.id, h.department_id, d.club_id
     FROM help_requests h
     LEFT JOIN department_help_desks d ON d.id = h.department_id
     WHERE h.id = $1`,
    [id]
  );
  if (existing.rowCount === 0) throw new HttpError(404, 'Help request not found.', 'NOT_FOUND');
  if (actor && actor.role !== 'admin') {
    if (!actor.club_id || existing.rows[0].club_id !== actor.club_id) {
      throw new HttpError(403, 'You can only update help requests for your own department.', 'FORBIDDEN');
    }
  }

  const res = await query(
    `UPDATE help_requests SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
    [status, id]
  );
  liveBus.emit('live', { type: 'help_request', departmentId: existing.rows[0].department_id || null });
  return res.rows[0];
}
