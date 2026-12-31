import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import {
  DashIcons,
  EmptyState,
  GreetingBanner,
  StatTile,
} from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { RoleTabs, VENDOR_TABS } from '../../../../shared/components/RoleTabs.jsx';
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatDateIST, formatRupees, formatTimeIST } from '../../../../shared/utils/time.js';
import './VendorHomePage.css';

export function VendorHomePage() {
  const { user } = useAuth();
  const [stalls, setStalls] = useState([]);
  const [dashboard, setDashboard] = useState({
    summary: {
      orders_today: 0,
      sales_today_paise: 0,
      pending_orders: 0,
      total_orders: 0,
      total_sales_paise: 0,
    },
    recentOrders: [],
    topItems: [],
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Add item forms keyed by stall id
  const [newItems, setNewItems] = useState({});
  // Inline edit state for a single item at a time
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({ name: '', priceRupees: '' });
  // Custom wait-time drafts keyed by item id
  const [waitDrafts, setWaitDrafts] = useState({});

  const loadAll = useCallback(async () => {
    try {
      const [sRes, dRes] = await Promise.all([
        apiFetch('/vendor/stalls'),
        apiFetch('/vendor/dashboard'),
      ]);
      setStalls(sRes.stalls || []);
      setDashboard({
        summary: dRes.summary || {
          orders_today: 0,
          sales_today_paise: 0,
          pending_orders: 0,
          total_orders: 0,
          total_sales_paise: 0,
        },
        recentOrders: dRes.recentOrders || [],
        topItems: dRes.topItems || [],
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function toggleStallOpen(stall) {
    setError('');
    setSuccess('');
    setBusyId(stall.id);
    try {
      await apiFetch(`/vendor/stalls/${stall.id}/status`, {
        method: 'PATCH',
        body: { isOpen: !stall.is_open },
      });
      setSuccess(`${stall.name} is now ${!stall.is_open ? 'open' : 'closed'}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function toggleItem(item) {
    setError('');
    setSuccess('');
    setBusyId(item.id);
    try {
      await apiFetch(`/vendor/menu/${item.id}/availability`, {
        method: 'PATCH',
        body: { isAvailable: !item.is_available },
      });
      setSuccess(`${item.name} marked ${!item.is_available ? 'available' : 'sold out'}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function setWaitTime(item, minutesOrNull) {
    setError('');
    setSuccess('');
    setBusyId(`wait-${item.id}`);
    try {
      const val =
        minutesOrNull === null || minutesOrNull === ''
          ? null
          : Math.max(0, Math.min(120, Math.round(Number(minutesOrNull))));
      if (val !== null && Number.isNaN(val)) {
        setError('Enter a whole number between 0 and 120 minutes.');
        return;
      }
      await apiFetch(`/vendor/menu/${item.id}/wait`, {
        method: 'PATCH',
        body: { estimatedWaitMin: val },
      });
      setWaitDrafts((prev) => ({ ...prev, [item.id]: '' }));
      setSuccess(
        val === null
          ? `Cleared wait time for ${item.name}.`
          : `Set wait time for ${item.name} to about ${val} min.`
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(item) {
    setEditingId(item.id);
    setEditDraft({
      name: item.name,
      priceRupees: String(item.price_paise / 100),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft({ name: '', priceRupees: '' });
  }

  async function saveEdit(item) {
    setError('');
    setSuccess('');
    setBusyId(item.id);
    try {
      await apiFetch(`/vendor/menu/${item.id}`, {
        method: 'PATCH',
        body: {
          name: editDraft.name,
          priceRupees: Number(editDraft.priceRupees),
        },
      });
      setEditingId(null);
      setSuccess(`Updated "${editDraft.name}".`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddItem(e, stallId) {
    e.preventDefault();
    const draft = newItems[stallId] || { name: '', priceRupees: '' };
    setError('');
    setSuccess('');
    setBusyId(`add-${stallId}`);
    try {
      const res = await apiFetch(`/vendor/stalls/${stallId}/menu`, {
        method: 'POST',
        body: {
          name: draft.name,
          priceRupees: Number(draft.priceRupees),
          isAvailable: true,
        },
      });
      setNewItems((prev) => ({ ...prev, [stallId]: { name: '', priceRupees: '' } }));
      setSuccess(`Added "${res.item.name}" to your menu.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const totalItems = stalls.reduce((sum, s) => sum + s.items.length, 0);
  const availableItems = stalls.reduce(
    (sum, s) => sum + s.items.filter((i) => i.is_available).length,
    0
  );
  const soldOutItems = totalItems - availableItems;
  const { summary, recentOrders, topItems } = dashboard;

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Vendor"
          title={`Welcome, ${user.name}`}
          subtitle="Run your stall, update prices, and track today's sales."
          tone="yellow"
          actions={
            <Link
              to={stalls[0] ? `/map?stall=${stalls[0].svg_group_id}` : '/map'}
              className="pearl-btn pearl-btn-ghost"
            >
              View on Map
            </Link>
          }
        />
        <RoleTabs tabs={VENDOR_TABS} label="Vendor sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        <section className="dash-stats-grid" aria-label="Stall summary">
          <StatTile icon={DashIcons.food} value={summary.orders_today} label="Orders Today" tone="cyan" />
          <StatTile
            icon={DashIcons.spark}
            value={summary.sales_today_paise > 0 ? formatRupees(summary.sales_today_paise) : '₹0'}
            label="Sales Today"
            tone="yellow"
          />
          <StatTile icon={DashIcons.check} value={availableItems} label="Available Items" tone="violet" />
          <StatTile icon={DashIcons.clock} value={soldOutItems} label="Sold Out" tone="pink" />
        </section>

        {loading ? (
          <div className="pearl-panel">Loading your stall…</div>
        ) : stalls.length === 0 ? (
          <section className="pearl-panel">
            <EmptyState
              icon="🍽"
              title="No stall linked yet"
              body="Ask a fest admin to link your account to your food stall."
            />
          </section>
        ) : (
          <div className="vendor-stalls-grid">
            {stalls.map((stall) => {
              const addDraft = newItems[stall.id] || { name: '', priceRupees: '' };
              return (
                <section
                  key={stall.id}
                  className={`pearl-panel vendor-stall-card ${stall.is_open ? 'is-open' : 'is-closed'}`}
                >
                  <div className="vendor-stall-head">
                    <div>
                      <div className="dash-list-top">
                        <span className={`pearl-chip ${stall.is_open ? 'pearl-chip-cyan' : 'pearl-chip-pink'}`}>
                          {stall.is_open ? 'Open' : 'Closed'}
                        </span>
                        <span className="dash-meta">{totalItems} items total</span>
                      </div>
                      <h2 className="vendor-stall-title">{stall.name}</h2>
                      <p className="dash-meta">{stall.description}</p>
                    </div>
                    <button
                      type="button"
                      className={`pearl-btn ${stall.is_open ? 'pearl-btn-ghost' : 'pearl-btn-secondary'}`}
                      disabled={busyId === stall.id}
                      onClick={() => toggleStallOpen(stall)}
                    >
                      {stall.is_open ? 'Close Stall' : 'Open Stall'}
                    </button>
                  </div>

                  {/* Add new menu item */}
                  <form
                    className="vendor-add-form"
                    onSubmit={(e) => handleAddItem(e, stall.id)}
                  >
                    <div>
                      <label className="pearl-label" htmlFor={`add-name-${stall.id}`}>
                        New menu item
                      </label>
                      <input
                        id={`add-name-${stall.id}`}
                        className="pearl-input"
                        required
                        minLength={2}
                        placeholder="e.g. Masala Chai"
                        value={addDraft.name}
                        onChange={(e) =>
                          setNewItems((prev) => ({
                            ...prev,
                            [stall.id]: { ...addDraft, name: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="pearl-label" htmlFor={`add-price-${stall.id}`}>
                        Price (₹)
                      </label>
                      <input
                        id={`add-price-${stall.id}`}
                        type="number"
                        min="1"
                        step="1"
                        className="pearl-input"
                        required
                        placeholder="60"
                        value={addDraft.priceRupees}
                        onChange={(e) =>
                          setNewItems((prev) => ({
                            ...prev,
                            [stall.id]: { ...addDraft, priceRupees: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <button
                      type="submit"
                      className="pearl-btn pearl-btn-yellow"
                      disabled={busyId === `add-${stall.id}`}
                    >
                      Add item
                    </button>
                  </form>

                  {stall.items.length === 0 ? (
                    <EmptyState title="No menu items yet" body="Add your first item above." />
                  ) : (
                    <ul className="dash-list vendor-menu-list">
                      {stall.items.map((item) => {
                        const isEditing = editingId === item.id;
                        return (
                          <li key={item.id} className="dash-list-row vendor-menu-row">
                            {isEditing ? (
                              <div className="vendor-edit-row">
                                <input
                                  className="pearl-input"
                                  aria-label={`Item name for ${item.name}`}
                                  value={editDraft.name}
                                  onChange={(e) =>
                                    setEditDraft((prev) => ({ ...prev, name: e.target.value }))
                                  }
                                />
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  className="pearl-input vendor-price-input"
                                  aria-label={`Price in rupees for ${item.name}`}
                                  value={editDraft.priceRupees}
                                  onChange={(e) =>
                                    setEditDraft((prev) => ({ ...prev, priceRupees: e.target.value }))
                                  }
                                />
                                <div className="vendor-item-actions">
                                  <button
                                    type="button"
                                    className="pearl-btn pearl-btn-secondary vendor-toggle"
                                    disabled={busyId === item.id}
                                    onClick={() => saveEdit(item)}
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className="pearl-btn pearl-btn-ghost vendor-toggle"
                                    disabled={busyId === item.id}
                                    onClick={cancelEdit}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="vendor-menu-info">
                                  <strong>{item.name}</strong>
                                  <span className="vendor-price">{formatRupees(item.price_paise)}</span>
                                </div>
                                <div className="vendor-item-actions">
                                  <button
                                    type="button"
                                    className="pearl-btn pearl-btn-ghost vendor-toggle"
                                    disabled={busyId === item.id}
                                    onClick={() => startEdit(item)}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className={`pearl-btn vendor-toggle ${item.is_available ? 'pearl-btn-secondary' : 'pearl-btn-primary'}`}
                                    disabled={busyId === item.id}
                                    onClick={() => toggleItem(item)}
                                    aria-pressed={item.is_available}
                                  >
                                    {item.is_available ? 'Available' : 'Sold out'}
                                  </button>
                                </div>

                                <div className="vendor-wait-row" aria-label={`Estimated wait for ${item.name}`}>
                                  <span className="dash-meta vendor-wait-label">
                                    Est. wait:{' '}
                                    {item.estimated_wait_min !== null && item.estimated_wait_min !== undefined
                                      ? `${item.estimated_wait_min} min`
                                      : 'Not set'}
                                    {item.wait_updated_at
                                      ? ` · Updated ${formatTimeIST(item.wait_updated_at)} IST`
                                      : ''}
                                  </span>
                                  <div className="vendor-wait-controls">
                                    {[5, 10, 15, 30].map((m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        className={`pearl-btn vendor-wait-chip ${item.estimated_wait_min === m ? 'pearl-btn-yellow' : 'pearl-btn-ghost'}`}
                                        disabled={busyId === `wait-${item.id}`}
                                        onClick={() => setWaitTime(item, m)}
                                      >
                                        {m}m
                                      </button>
                                    ))}
                                    <input
                                      type="number"
                                      min={0}
                                      max={120}
                                      className="pearl-input vendor-wait-input"
                                      placeholder="min"
                                      aria-label={`Custom wait minutes for ${item.name}`}
                                      value={waitDrafts[item.id] ?? ''}
                                      onChange={(e) =>
                                        setWaitDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="pearl-btn pearl-btn-secondary vendor-wait-chip"
                                      disabled={busyId === `wait-${item.id}` || (waitDrafts[item.id] ?? '') === ''}
                                      onClick={() => setWaitTime(item, waitDrafts[item.id])}
                                    >
                                      Set
                                    </button>
                                    {item.estimated_wait_min !== null && item.estimated_wait_min !== undefined && (
                                      <button
                                        type="button"
                                        className="pearl-btn pearl-btn-ghost vendor-wait-chip"
                                        disabled={busyId === `wait-${item.id}`}
                                        onClick={() => setWaitTime(item, null)}
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}

        {/* Balanced real-data sales & orders section */}
        <div className="dash-cols dash-cols-equal">
          <section className="pearl-panel vendor-list-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Recent Orders</h2>
              <span className="pearl-chip pearl-chip-cyan">
                {summary.pending_orders > 0 ? `${summary.pending_orders} pending` : `${summary.total_orders} total`}
              </span>
            </div>
            {recentOrders.length === 0 ? (
              <EmptyState
                title="No orders yet"
                body="Orders paid via QR will appear here automatically."
              />
            ) : (
              <div className="dash-scroll">
                <ul className="dash-list">
                  {recentOrders.map((o) => (
                    <li key={o.id} className="dash-list-row">
                      <div className="dash-list-top">
                        <strong>{o.items_summary || o.stall_name}</strong>
                        <span className="vendor-price">{formatRupees(o.total_paise)}</span>
                      </div>
                      <p className="dash-meta">
                        {formatDateIST(o.created_at)} · {formatTimeIST(o.created_at)} IST · {o.status}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="pearl-panel vendor-list-panel">
            <div className="dash-section-head">
              <h2 className="dash-section-title">Top-Selling Items</h2>
              <span className="pearl-chip pearl-chip-yellow">
                {summary.total_sales_paise > 0 ? `${formatRupees(summary.total_sales_paise)} total` : '₹0 total'}
              </span>
            </div>
            {topItems.length === 0 ? (
              <EmptyState
                title="No sales yet"
                body="Once customers pay at your stall, your best sellers show up here."
              />
            ) : (
              <div className="dash-scroll">
                <ul className="dash-list">
                  {topItems.map((it) => (
                    <li key={it.menu_item_id} className="dash-list-row">
                      <div className="dash-list-top">
                        <strong>{it.item_name}</strong>
                        <span className="vendor-price">{formatRupees(it.revenue_paise)}</span>
                      </div>
                      <p className="dash-meta">{it.qty_sold} sold</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
