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
import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import { formatRupees } from '../../../../shared/utils/time.js';
import './VendorHomePage.css';

export function VendorHomePage() {
  const { user } = useAuth();
  const [stalls, setStalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadStalls = useCallback(async () => {
    try {
      const res = await apiFetch('/vendor/stalls');
      setStalls(res.stalls || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStalls();
  }, [loadStalls]);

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
      await loadStalls();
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
      await loadStalls();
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

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Food Stall Hub"
          title={`Welcome, ${user.name}`}
          subtitle="Keep your menu fresh and let fest-goers know when your stall is open."
          tone="yellow"
          actions={
            <>
              <Link to="/vendor/redeem" className="pearl-btn pearl-btn-primary">
                Accept Payment
              </Link>
              <Link
                to={stalls[0] ? `/map?stall=${stalls[0].svg_group_id}` : '/map'}
                className="pearl-btn pearl-btn-secondary"
              >
                View Stall on Map
              </Link>
            </>
          }
        />

        {error && <p className="pearl-error" role="alert">{error}</p>}
        {success && <p className="pearl-success">{success}</p>}

        <section className="dash-stats-grid vendor-stats-3" aria-label="Menu summary">
          <StatTile icon={DashIcons.food} value={totalItems} label="Menu Items" tone="yellow" />
          <StatTile icon={DashIcons.spark} value={availableItems} label="Available Now" tone="cyan" />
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
            {stalls.map((stall) => (
              <section key={stall.id} className={`pearl-panel vendor-stall-card ${stall.is_open ? 'is-open' : 'is-closed'}`}>
                <div className="vendor-stall-head">
                  <div>
                    <div className="dash-list-top">
                      <span className={`pearl-chip ${stall.is_open ? 'pearl-chip-cyan' : 'pearl-chip-pink'}`}>
                        {stall.is_open ? 'Open' : 'Closed'}
                      </span>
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

                {stall.items.length === 0 ? (
                  <EmptyState title="No menu items yet" body="Items added for this stall will appear here." />
                ) : (
                  <ul className="dash-list vendor-menu-list">
                    {stall.items.map((item) => (
                      <li key={item.id} className="dash-list-row vendor-menu-row">
                        <div className="vendor-menu-info">
                          <strong>{item.name}</strong>
                          <span className="vendor-price">{formatRupees(item.price_paise)}</span>
                        </div>
                        <button
                          type="button"
                          className={`pearl-btn vendor-toggle ${item.is_available ? 'pearl-btn-secondary' : 'pearl-btn-primary'}`}
                          disabled={busyId === item.id}
                          onClick={() => toggleItem(item)}
                          aria-pressed={item.is_available}
                        >
                          {item.is_available ? 'Available' : 'Sold out'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
