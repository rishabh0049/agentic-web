/** Checks on the visitor's behalf while the page is open, for the organisations they chose. */
import { useEffect } from 'react';

import { errorText, logError } from '../../../src/shared/logger.ts';
import type { CareDesk } from './care-desk.ts';
import type { CareRecord } from './care-store.ts';

const FRESH_FOR_MS = 10 * 60_000;
const EVERY_MS = 30 * 60_000;

/** Steps that ask something of the visitor. */
export function flagged(record: CareRecord): string[] {
  return Object.entries(record.lastCheck?.results ?? {})
    .filter(([, r]) => r.status === 'action-needed' || r.status === 'withdrawn' || r.status === 'review')
    .map(([id]) => id);
}

export function useAutoCheck(desk: CareDesk, watching: boolean, onNewProblem: () => void): void {
  useEffect(() => {
    if (!watching) return;
    let running = false;
    const check = async (evenIfFresh: boolean) => {
      // Offline, a check would only replace good results with "cannot verify".
      if (running || !navigator.onLine) return;
      const last = desk.getState().lastCheck?.checkedAt;
      if (!evenIfFresh && last && Date.now() - Date.parse(last) < FRESH_FOR_MS) return;
      running = true;
      try {
        const before = new Set(flagged(desk.getState()));
        const result = await desk.checkForCorrections({ automatic: true });
        if (result.success && flagged(desk.getState()).some((id) => !before.has(id))) onNewProblem();
      } catch (error) {
        logError('useAutoCheck', 'automatic check failed', { error: errorText(error) });
      } finally {
        running = false;
      }
    };
    void check(true);
    const timer = setInterval(() => void check(false), EVERY_MS);
    const wake = () => {
      if (document.visibilityState === 'visible') void check(false);
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [desk, watching, onNewProblem]);
}
