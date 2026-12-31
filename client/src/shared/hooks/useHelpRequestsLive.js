import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';

export const HELP_PROBLEM_LABELS = {
  av_sound: 'Sound / mic / AV issue',
  lights_power: 'Lights / power issue',
  crowd_safety: 'Crowd / safety concern',
  stage_ops: 'Stage / setup help',
  tickets_entry: 'Entry / pass issue',
  cleanliness_water: 'Cleanliness / water',
  lost_found: 'Lost & found / directions',
  dept_request: 'Department request',
  other: 'Something else',
};

/** Notify same-tab components immediately after a user sends or updates a help request. */
export function notifyHelpUpdated() {
  window.dispatchEvent(new CustomEvent('pearl:help-updated'));
}

/**
 * Live hook for incoming & sent help requests scoped to `/admin` or `/club`.
 * Subscribes to the matching SSE stream so counts & priority banners update without refresh.
 */
export function useHelpRequestsLive(apiPrefix = '/club') {
  const [requests, setRequests] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);
  const [openCount, setOpenCount] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`${apiPrefix}/help-requests`);
      const list = res.requests || [];
      setRequests(list);
      setSentRequests(res.sentRequests || []);
      const open = res.counts?.open ?? list.filter((r) => r.status === 'open').length;
      const active =
        res.counts?.active ?? list.filter((r) => r.status === 'open' || r.status === 'acknowledged').length;
      setOpenCount(open);
      setActiveCount(active);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiPrefix]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onLocalUpdate = () => load();
    window.addEventListener('pearl:help-updated', onLocalUpdate);

    const streamUrl =
      apiPrefix === '/admin' ? '/api/admin/live/stream' : '/api/club/help-requests/stream';
    const eventName = apiPrefix === '/admin' ? 'metrics' : 'help';

    const stream = new EventSource(streamUrl, { withCredentials: true });
    stream.addEventListener(eventName, (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (apiPrefix === '/admin') {
          if (typeof data.helpRequests?.open === 'number') {
            setOpenCount(data.helpRequests.open);
            setActiveCount(data.helpRequests.active ?? data.helpRequests.open);
          }
          if (data.trigger === 'help_request') {
            load();
          }
        } else {
          if (typeof data.open === 'number') {
            setOpenCount(data.open);
            setActiveCount(data.active ?? data.open);
          }
          if (data.trigger === 'help_request') {
            load();
          }
        }
      } catch {
        // Ignore malformed SSE frame
      }
    });

    return () => {
      window.removeEventListener('pearl:help-updated', onLocalUpdate);
      stream.close();
    };
  }, [apiPrefix, load]);

  const setStatus = useCallback(
    async (id, status) => {
      setError('');
      setBusyId(id);
      try {
        await apiFetch(`${apiPrefix}/help-requests/${id}/status`, {
          method: 'PATCH',
          body: { status },
        });
        await load();
        notifyHelpUpdated();
      } catch (err) {
        setError(err.message);
      } finally {
        setBusyId(null);
      }
    },
    [apiPrefix, load]
  );

  return {
    requests,
    sentRequests,
    openCount,
    activeCount,
    loading,
    busyId,
    error,
    reload: load,
    setStatus,
  };
}

/** Lightweight live count hook used by RoleTabs to display the Help Desk badge (hides at 0). */
export function useOpenHelpCount(apiPrefix) {
  const [openCount, setOpenCount] = useState(0);

  useEffect(() => {
    if (!apiPrefix) {
      setOpenCount(0);
      return undefined;
    }

    let cancelled = false;
    const fetchCount = () => {
      apiFetch(`${apiPrefix}/help-requests`)
        .then((res) => {
          if (cancelled) return;
          const cnt =
            res.counts?.open ?? (res.requests || []).filter((r) => r.status === 'open').length;
          setOpenCount(cnt);
        })
        .catch(() => {
          // Non-fatal badge lookup
        });
    };

    fetchCount();
    window.addEventListener('pearl:help-updated', fetchCount);

    const streamUrl =
      apiPrefix === '/admin' ? '/api/admin/live/stream' : '/api/club/help-requests/stream';
    const eventName = apiPrefix === '/admin' ? 'metrics' : 'help';
    const stream = new EventSource(streamUrl, { withCredentials: true });
    stream.addEventListener(eventName, (ev) => {
      if (cancelled) return;
      try {
        const data = JSON.parse(ev.data);
        const cnt = apiPrefix === '/admin' ? data.helpRequests?.open : data.open;
        if (typeof cnt === 'number') setOpenCount(cnt);
      } catch {
        // Ignore malformed frame
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener('pearl:help-updated', fetchCount);
      stream.close();
    };
  }, [apiPrefix]);

  return openCount;
}
