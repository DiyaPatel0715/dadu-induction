import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';

function normalizeRoom(room) {
  const trimmed = (room || '').trim();
  return trimmed === '' ? null : trimmed.toUpperCase();
}

/** Recomputes is_shared_room for every department occupying a given G Block room. */
async function syncRoomSharedFlag(client, normalizedRoom) {
  if (!normalizedRoom) return;
  const occupants = await client.query(
    `SELECT id FROM department_help_desks WHERE UPPER(g_block_room) = $1 FOR UPDATE`,
    [normalizedRoom]
  );
  const shared = occupants.rowCount > 1;
  await client.query(
    `UPDATE department_help_desks SET is_shared_room = $1, updated_at = NOW()
     WHERE UPPER(g_block_room) = $2`,
    [shared, normalizedRoom]
  );
}

/** Lists all G Block help-desk departments with linked club names (if any). */
export async function listHelpDeskDepartments() {
  const res = await query(
    `SELECT d.id, d.code, d.full_name, d.club_id, d.g_block_room,
            d.stuccan_name, d.stuccan_phone, d.contact_label, d.contacts,
            d.is_shared_room, d.notes, d.updated_at,
            c.name AS club_name, c.slug AS club_slug
     FROM department_help_desks d
     LEFT JOIN clubs c ON c.id = d.club_id
     ORDER BY d.code ASC`
  );
  return res.rows;
}

function sanitizeContacts(contacts) {
  if (!Array.isArray(contacts)) return [];
  return contacts
    .map((c) => ({
      role: String(c.role || '').trim(),
      name: String(c.name || '').trim(),
      phone: String(c.phone || '').trim(),
    }))
    .filter((c) => c.role || c.name || c.phone);
}

/** Admin creates a new department help-desk entry with room-sharing guard. */
export async function createHelpDeskDepartment({
  code,
  fullName = '',
  clubId = null,
  gBlockRoom = '',
  stuccanName = '',
  stuccanPhone = '',
  contactLabel = 'StuCCAN Contact',
  contacts = [],
  notes = '',
  confirmShared = false,
  adminUserId,
}) {
  const normRoom = normalizeRoom(gBlockRoom);
  const cleanContacts = sanitizeContacts(contacts);

  return withTransaction(async (client) => {
    if (normRoom) {
      const conflicts = await client.query(
        `SELECT id, code, g_block_room FROM department_help_desks
         WHERE UPPER(g_block_room) = $1 FOR UPDATE`,
        [normRoom]
      );
      if (conflicts.rowCount > 0 && !confirmShared) {
        const names = conflicts.rows.map((r) => r.code).join(', ');
        throw new HttpError(
          409,
          `Room ${normRoom} is already assigned to ${names}. Confirm sharing to assign both.`,
          'ROOM_ALREADY_ASSIGNED',
          { room: normRoom, occupants: conflicts.rows }
        );
      }
    }

    const res = await client.query(
      `INSERT INTO department_help_desks
         (code, full_name, club_id, g_block_room, stuccan_name, stuccan_phone,
          contact_label, contacts, is_shared_room, notes, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, FALSE, $9, $10)
       RETURNING *`,
      [
        code.trim(),
        fullName.trim(),
        clubId || null,
        normRoom,
        cleanContacts.length > 0 ? '' : stuccanName.trim(),
        cleanContacts.length > 0 ? '' : stuccanPhone.trim(),
        (contactLabel || 'StuCCAN Contact').trim(),
        JSON.stringify(cleanContacts),
        notes.trim(),
        adminUserId,
      ]
    );

    if (normRoom) await syncRoomSharedFlag(client, normRoom);
    const refreshed = await client.query(
      `SELECT d.*, c.name AS club_name, c.slug AS club_slug
       FROM department_help_desks d LEFT JOIN clubs c ON c.id = d.club_id WHERE d.id = $1`,
      [res.rows[0].id]
    );
    return refreshed.rows[0];
  });
}

/** Admin updates a department's room, StuCCAN / member contacts, notes, or linked club. */
export async function updateHelpDeskDepartment({
  id,
  code,
  fullName,
  clubId,
  gBlockRoom,
  stuccanName,
  stuccanPhone,
  contactLabel,
  contacts,
  notes,
  confirmShared = false,
  adminUserId,
}) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT * FROM department_help_desks WHERE id = $1 FOR UPDATE',
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing) throw new HttpError(404, 'Department not found.', 'DEPARTMENT_NOT_FOUND');

    const oldRoom = normalizeRoom(existing.g_block_room);
    const nextRoom = gBlockRoom !== undefined ? normalizeRoom(gBlockRoom) : oldRoom;

    if (nextRoom && nextRoom !== oldRoom) {
      const conflicts = await client.query(
        `SELECT id, code, g_block_room FROM department_help_desks
         WHERE UPPER(g_block_room) = $1 AND id <> $2 FOR UPDATE`,
        [nextRoom, id]
      );
      if (conflicts.rowCount > 0 && !confirmShared) {
        const names = conflicts.rows.map((r) => r.code).join(', ');
        throw new HttpError(
          409,
          `Room ${nextRoom} is already assigned to ${names}. Confirm sharing to assign both.`,
          'ROOM_ALREADY_ASSIGNED',
          { room: nextRoom, occupants: conflicts.rows }
        );
      }
    }

    const nextContacts =
      contacts !== undefined ? sanitizeContacts(contacts) : existing.contacts || [];
    const nextLabel =
      contactLabel !== undefined ? contactLabel.trim() || 'StuCCAN Contact' : existing.contact_label;

    await client.query(
      `UPDATE department_help_desks
       SET code = $1,
           full_name = $2,
           club_id = $3,
           g_block_room = $4,
           stuccan_name = $5,
           stuccan_phone = $6,
           contact_label = $7,
           contacts = $8::jsonb,
           notes = $9,
           updated_by = $10,
           updated_at = NOW()
       WHERE id = $11`,
      [
        code !== undefined ? code.trim() : existing.code,
        fullName !== undefined ? fullName.trim() : existing.full_name,
        clubId !== undefined ? clubId || null : existing.club_id,
        nextRoom,
        nextContacts.length > 0
          ? ''
          : stuccanName !== undefined
            ? stuccanName.trim()
            : existing.stuccan_name,
        nextContacts.length > 0
          ? ''
          : stuccanPhone !== undefined
            ? stuccanPhone.trim()
            : existing.stuccan_phone,
        nextLabel,
        JSON.stringify(nextContacts),
        notes !== undefined ? notes.trim() : existing.notes,
        adminUserId,
        id,
      ]
    );

    if (oldRoom && oldRoom !== nextRoom) await syncRoomSharedFlag(client, oldRoom);
    if (nextRoom) await syncRoomSharedFlag(client, nextRoom);

    const refreshed = await client.query(
      `SELECT d.*, c.name AS club_name, c.slug AS club_slug
       FROM department_help_desks d LEFT JOIN clubs c ON c.id = d.club_id WHERE d.id = $1`,
      [id]
    );
    return refreshed.rows[0];
  });
}

/** Admin deletes a department and refreshes shared-room flags on its former room. */
export async function deleteHelpDeskDepartment(id) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      'DELETE FROM department_help_desks WHERE id = $1 RETURNING id, code, g_block_room',
      [id]
    );
    if (existingRes.rowCount === 0) {
      throw new HttpError(404, 'Department not found.', 'DEPARTMENT_NOT_FOUND');
    }
    const oldRoom = normalizeRoom(existingRes.rows[0].g_block_room);
    if (oldRoom) await syncRoomSharedFlag(client, oldRoom);
    return existingRes.rows[0];
  });
}
