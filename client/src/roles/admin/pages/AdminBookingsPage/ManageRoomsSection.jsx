import { useState } from 'react';
import { apiFetch } from '../../../../shared/api/client.js';
import './ManageRoomsSection.css';

export function ManageRoomsSection({ rooms, onChanged, onError, onSuccess }) {
  const [newRoom, setNewRoom] = useState({ name: '', capacity: 60 });
  const [drafts, setDrafts] = useState({});
  const [busyId, setBusyId] = useState(null);

  function getDraft(room) {
    return drafts[room.id] || { name: room.name, capacity: room.capacity };
  }

  function setField(room, field, value) {
    setDrafts((prev) => ({
      ...prev,
      [room.id]: { ...getDraft(room), [field]: value },
    }));
  }

  async function handleAdd(e) {
    e.preventDefault();
    onError('');
    onSuccess('');
    setBusyId('new');
    try {
      const res = await apiFetch('/admin/rooms', {
        method: 'POST',
        body: {
          name: newRoom.name,
          capacity: Number(newRoom.capacity),
          svgGroupId: null, // new room may have no spot on the map
          isBookable: true,
        },
      });
      setNewRoom({ name: '', capacity: 60 });
      onSuccess(`Added room "${res.room.name}".`);
      await onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSave(room) {
    const d = getDraft(room);
    onError('');
    onSuccess('');
    setBusyId(room.id);
    try {
      await apiFetch(`/admin/rooms/${room.id}`, {
        method: 'PATCH',
        body: { name: d.name, capacity: Number(d.capacity) },
      });
      onSuccess(`Updated "${d.name}".`);
      await onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActive(room) {
    onError('');
    onSuccess('');
    setBusyId(room.id);
    try {
      await apiFetch(`/admin/rooms/${room.id}`, {
        method: 'PATCH',
        body: { isActive: !room.is_active },
      });
      onSuccess(`"${room.name}" is now ${!room.is_active ? 'active' : 'inactive'}.`);
      await onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(room) {
    if (!window.confirm(`Delete "${room.name}"?`)) return;
    onError('');
    onSuccess('');
    setBusyId(room.id);
    try {
      await apiFetch(`/admin/rooms/${room.id}`, { method: 'DELETE' });
      onSuccess(`Deleted "${room.name}".`);
      await onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="pearl-panel mrs-panel">
      <div className="dash-section-head">
        <h2 className="dash-section-title">Manage rooms</h2>
      </div>
      <p className="dash-meta mrs-hint">
        Add rooms (even without a spot on the map), update name and capacity, or deactivate unused rooms.
        Rooms with bookings or scheduled events cannot be deleted.
      </p>

      <form onSubmit={handleAdd} className="mrs-add-form">
        <div>
          <label className="pearl-label" htmlFor="mr-name">New room name</label>
          <input
            id="mr-name"
            className="pearl-input"
            required
            placeholder="e.g. G Block Seminar Hall"
            value={newRoom.name}
            onChange={(e) => setNewRoom({ ...newRoom, name: e.target.value })}
          />
        </div>
        <div>
          <label className="pearl-label" htmlFor="mr-cap">Capacity</label>
          <input
            id="mr-cap"
            type="number"
            min={1}
            className="pearl-input"
            required
            value={newRoom.capacity}
            onChange={(e) => setNewRoom({ ...newRoom, capacity: e.target.value })}
          />
        </div>
        <button type="submit" className="pearl-btn pearl-btn-primary" disabled={busyId === 'new'}>
          Add room
        </button>
      </form>

      <div className="mrs-scroll-box">
        <ul className="mrs-list">
          {rooms.map((room) => {
            const d = getDraft(room);
            const inUse = room.bookings_count > 0 || room.sessions_count > 0;
            return (
              <li key={room.id} className={`mrs-item ${room.is_active ? '' : 'is-inactive'}`}>
                <div className="mrs-badges">
                  <span className={`pearl-chip ${room.is_active ? 'pearl-chip-cyan' : 'pearl-chip-pink'}`}>
                    {room.is_active ? 'Active' : 'Inactive'}
                  </span>
                  {!room.svg_group_id && (
                    <span className="pearl-chip pearl-chip-violet">Not on map</span>
                  )}
                  {!room.is_bookable && (
                    <span className="pearl-chip pearl-chip-yellow">Group / Landmark</span>
                  )}
                  {inUse && (
                    <span className="dash-meta mrs-usage">
                      {room.bookings_count} bookings · {room.sessions_count} events
                    </span>
                  )}
                </div>

                <div className="mrs-edit-row">
                  <input
                    className="pearl-input"
                    aria-label={`Room name for ${room.name}`}
                    value={d.name}
                    onChange={(e) => setField(room, 'name', e.target.value)}
                  />
                  <input
                    type="number"
                    min={1}
                    className="pearl-input mrs-cap-input"
                    aria-label={`Capacity for ${room.name}`}
                    value={d.capacity}
                    onChange={(e) => setField(room, 'capacity', e.target.value)}
                  />
                  <button
                    type="button"
                    className="pearl-btn pearl-btn-secondary mrs-btn"
                    disabled={busyId === room.id}
                    onClick={() => handleSave(room)}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="pearl-btn pearl-btn-ghost mrs-btn"
                    disabled={busyId === room.id}
                    onClick={() => handleToggleActive(room)}
                  >
                    {room.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                  {!inUse && (
                    <button
                      type="button"
                      className="pearl-btn pearl-btn-primary mrs-btn"
                      disabled={busyId === room.id}
                      onClick={() => handleDelete(room)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
