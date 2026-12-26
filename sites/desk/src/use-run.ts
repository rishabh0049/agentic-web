import { useCallback, useState } from 'react';

import { keepFocus } from '../../../src/shared/focus.ts';
import { errorText, logError } from '../../../src/shared/logger.ts';
import type { DeskResult } from './care-desk.ts';

export interface Notice {
  kind: 'ok' | 'error';
  text: string;
  /** Something the visitor can do about it, such as undo. */
  action?: { label: string; run: () => void };
}

/** Runs one desk operation at a time and turns its result into a message. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const run = useCallback(
    async <T>(work: () => DeskResult<T> | Promise<DeskResult<T>>, success?: (data: T) => string) => {
      const restoreFocus = keepFocus();
      // The pressed button shows that it is working, if the work takes long enough to see.
      const pressed = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
      pressed?.setAttribute('aria-busy', 'true');
      setBusy(true);
      setNotice(null);
      try {
        const result = await work();
        if (!result.success) setNotice({ kind: 'error', text: result.error });
        else if (success) setNotice({ kind: 'ok', text: success(result.data) });
        return result.success;
      } catch (error) {
        logError('useRun', 'operation failed unexpectedly', { error: errorText(error) });
        setNotice({ kind: 'error', text: 'Something went wrong. Nothing else was changed.' });
        return false;
      } finally {
        pressed?.removeAttribute('aria-busy');
        setBusy(false);
        restoreFocus();
      }
    },
    [],
  );

  return { busy, notice, setNotice, run };
}

export type Run = ReturnType<typeof useRun>['run'];
