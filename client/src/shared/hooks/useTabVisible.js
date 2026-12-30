import { useEffect, useState } from 'react';

/** Tracks whether the browser tab is visible so animations/timers pause in the background. */
export function useTabVisible() {
  const [visible, setVisible] = useState(
    () => (typeof document === 'undefined' ? true : document.visibilityState === 'visible')
  );

  useEffect(() => {
    function onChange() {
      setVisible(document.visibilityState === 'visible');
    }
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  return visible;
}
