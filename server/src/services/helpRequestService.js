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

export async function getHelpRequestOptions() {
  const venuesRes = await query(
    `SELECT id, name, svg_group_id FROM venues WHERE is_active = TRUE ORDER BY name ASC`
  );
  return {
    venues: venuesRes.rows,
    categories: PROBLEM_CATEGORIES.map(({ key, label }) => ({ key, label })),
  };
}

/**
 * Routes an attendee "I need help" report to the matching Help Desk department.
 * Departments without a linked club login are clearly flagged as handledByAdmin.
 * Never returns private StuCCAN phone numbers.
 */
export async function createHelpRequest({
  venueId,
  problemCategory,
  description = '',
  reporterName = 'Attendee',
  reporterUserId = null,
}) {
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

  // Look up the matching department in Help Desk (fall back to SUC if renamed/removed)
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
       (venue_id, problem_category, department_id, department_code, description, reporter_name, reporter_user_id, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')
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

  liveBus.emit('live', { type: 'help_request' });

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

/** Admin sees ALL help requests; a club sees ONLY requests routed to its own linked department. */
export async function listHelpRequests(actor = null) {
  if (actor && actor.role !== 'admin') {
    if (!actor.club_id) return [];
    const res = await query(
      `SELECT h.id, h.problem_category, h.department_code, h.description,
              h.reporter_name, h.status, h.created_at,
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
           h.reporter_name, h.status, h.created_at,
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

export async function updateHelpRequestStatus(id, status, actor = null) {
  if (!['open', 'acknowledged', 'resolved'].includes(status)) {
    throw new HttpError(400, 'Choose open, acknowledged, or resolved.', 'INVALID_STATUS');
  }
  const existing = await query(
    `SELECT h.id, d.club_id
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
  liveBus.emit('live', { type: 'help_request' });
  return res.rows[0];
}
