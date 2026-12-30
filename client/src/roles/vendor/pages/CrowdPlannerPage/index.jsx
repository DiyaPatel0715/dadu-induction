import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../../shared/api/client.js';
import { EmptyState, GreetingBanner } from '../../../../shared/components/DashboardKit.jsx';
import { DiscoBackdrop } from '../../../../shared/components/DiscoBackdrop.jsx';
import { RoleTabs, VENDOR_TABS } from '../../../../shared/components/RoleTabs.jsx';
import { formatCalendarDate } from '../../../../shared/utils/time.js';
import './CrowdPlannerPage.css';

export function CrowdPlannerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDay = Number(searchParams.get('day'));
  const activeDay = [1, 2, 3].includes(initialDay) ? initialDay : 1;

  const [days, setDays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/vendor/crowd-planner')
      .then((res) => setDays(res.days || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  function selectDay(d) {
    setSearchParams({ day: String(d) }, { replace: true });
  }

  const current = days.find((d) => d.day === activeDay) || { day: activeDay, date: '', hours: [] };
  const maxActive = Math.max(1, ...current.hours.map((h) => h.totalActive));
  const maxCrowd = Math.max(1, ...current.hours.map((h) => h.estimatedCrowd));

  return (
    <>
      <DiscoBackdrop />
      <main className="pearl-shell dash-page">
        <GreetingBanner
          kicker="Vendor · Estimate Only"
          title="Crowd Planner"
          subtitle="See how many events and concerts run each hour so you can prep stock ahead of busy times."
          tone="cyan"
        />
        <RoleTabs tabs={VENDOR_TABS} label="Vendor sections" />

        {error && <p className="pearl-error" role="alert">{error}</p>}

        <section className="pearl-panel cp-notice">
          <strong>Estimate only.</strong> Totals reflect confirmed registrations for overlapping events and concerts.
          No attendee names or contact details are shown.
        </section>

        <div className="cp-tabs" role="tablist" aria-label="Select fest day">
          {[1, 2, 3].map((d) => {
            const info = days.find((x) => x.day === d);
            const isSelected = activeDay === d;
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`pearl-btn cp-day-tab ${isSelected ? 'pearl-btn-secondary' : 'pearl-btn-ghost'}`}
                onClick={() => selectDay(d)}
              >
                Day {d}
                {info?.date ? ` · ${formatCalendarDate(info.date)}` : ''}
              </button>
            );
          })}
        </div>

        <section className="pearl-panel cp-card">
          <div className="dash-section-head">
            <h2 className="dash-section-title">
              Day {activeDay} Hourly Activity
              {current.date ? ` · ${formatCalendarDate(current.date)}` : ''}
            </h2>
            <span className="pearl-chip pearl-chip-yellow">Estimate</span>
          </div>

          {loading ? (
            <p className="dash-meta">Loading hourly activity…</p>
          ) : current.hours.length === 0 ? (
            <EmptyState title="No schedule data yet" body="Hourly counts appear once events are published." />
          ) : (
            <div className="dash-scroll cp-scroll">
              <ul className="dash-list">
                {current.hours.map((h) => {
                  const pct = Math.round((h.totalActive / maxActive) * 100);
                  const isBusy = h.concertCount > 0 || h.totalActive >= Math.max(3, maxActive - 1);
                  const crowdWidth = h.estimatedCrowd > 0 ? Math.max(6, Math.round((h.estimatedCrowd / maxCrowd) * 100)) : 0;

                  return (
                    <li key={h.hour} className={`dash-list-row cp-row ${isBusy ? 'is-busy' : ''}`}>
                      <div className="cp-hour-col">
                        <strong className="cp-hour-label">{h.label}</strong>
                        {h.isOvernight && (
                          <span className="pearl-chip pearl-chip-violet cp-chip-xs">Overnight</span>
                        )}
                      </div>

                      <div className="cp-bar-col">
                        <div className="cp-bar-track" aria-hidden="true">
                          <div
                            className={`cp-bar-fill ${h.concertCount > 0 ? 'is-concert' : isBusy ? 'is-peak' : ''}`}
                            style={{ width: `${h.totalActive > 0 ? Math.max(10, pct) : 0}%` }}
                          />
                        </div>
                        {crowdWidth > 0 && (
                          <p className="dash-meta cp-titles">
                            Est. {h.estimatedCrowd} registered across overlapping sessions
                          </p>
                        )}
                        {h.titles.length > 0 && (
                          <p className="dash-meta cp-titles">
                            {h.titles.slice(0, 4).join(' · ')}
                            {h.titles.length > 4 ? ` +${h.titles.length - 4} more` : ''}
                          </p>
                        )}
                      </div>

                      <div className="cp-counts-col">
                        <span className="pearl-chip pearl-chip-cyan">
                          {h.eventCount} {h.eventCount === 1 ? 'event' : 'events'}
                        </span>
                        {h.concertCount > 0 && (
                          <span className="pearl-chip pearl-chip-pink">
                            {h.concertCount} {h.concertCount === 1 ? 'concert' : 'concerts'}
                          </span>
                        )}
                        <span className="dash-meta cp-est-num">
                          Est. {h.estimatedCrowd} reg
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
