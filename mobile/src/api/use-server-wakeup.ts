import { useCallback, useEffect, useState } from 'react';
import { COLD_START_SPINNER_DELAY_MS, COLD_START_TIMEOUT_MS } from './config';
import { pingHealth } from './health';

export type WakeupState = 'checking' | 'ready' | 'failed';

export interface ServerWakeup {
  state: WakeupState;
  /**
   * True only once the check has been outstanding longer than
   * COLD_START_SPINNER_DELAY_MS. A warm server answers in well under that, so
   * the "waking up" screen never flashes on a normal launch.
   */
  showProgress: boolean;
  error: unknown;
  retry: () => void;
}

/**
 * Pings /health once at launch, before the app commits to showing anything.
 *
 * The backend is on Render's free tier, which spins the instance down after
 * 15 minutes idle and takes about a minute to bring it back. Without this,
 * the first launch of the day looks like a broken app: the login button does
 * nothing for 60 seconds and then works. Naming the cause ("free hosting
 * sleeps when idle") turns a bug into a known cost.
 */
export function useServerWakeup(): ServerWakeup {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<WakeupState>('checking');
  const [showProgress, setShowProgress] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;

    setState('checking');
    setShowProgress(false);
    setError(null);

    const spinnerTimer = setTimeout(() => {
      if (!cancelled) setShowProgress(true);
    }, COLD_START_SPINNER_DELAY_MS);

    pingHealth(COLD_START_TIMEOUT_MS)
      .then(() => {
        if (cancelled) return;
        setState('ready');
      })
      .catch((thrown: unknown) => {
        if (cancelled) return;
        setError(thrown);
        setState('failed');
      })
      .finally(() => {
        clearTimeout(spinnerTimer);
      });

    return () => {
      cancelled = true;
      clearTimeout(spinnerTimer);
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { state, showProgress, error, retry };
}
