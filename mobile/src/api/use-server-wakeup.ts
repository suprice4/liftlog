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

/** What one attempt concluded. Tagged with its attempt, so it can go stale. */
interface Outcome {
  attempt: number;
  state: 'ready' | 'failed';
  error: unknown;
}

/**
 * Pings /health once at launch, before the app commits to showing anything.
 *
 * The backend is on Render's free tier, which spins the instance down after
 * 15 minutes idle and takes about a minute to bring it back. Without this,
 * the first launch of the day looks like a broken app: the login button does
 * nothing for 60 seconds and then works. Naming the cause ("free hosting
 * sleeps when idle") turns a bug into a known cost.
 *
 * Note the shape: nothing is reset when Retry is pressed. `attempt` is the
 * single source of truth, and anything recorded against an earlier attempt is
 * stale by comparison, so "checking" is *derived* rather than assigned. That
 * keeps every setState in this hook inside an async callback - a timer or a
 * promise - which is what React 19's `set-state-in-effect` rule is asking
 * for, and it also makes a stale result impossible to display rather than
 * merely unlikely.
 */
export function useServerWakeup(): ServerWakeup {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [slowAttempt, setSlowAttempt] = useState<number | null>(null);

  const current = outcome?.attempt === attempt ? outcome : null;
  const state: WakeupState = current?.state ?? 'checking';
  const error = current?.error ?? null;
  const showProgress = state === 'checking' && slowAttempt === attempt;

  useEffect(() => {
    let cancelled = false;

    const spinnerTimer = setTimeout(() => {
      if (!cancelled) setSlowAttempt(attempt);
    }, COLD_START_SPINNER_DELAY_MS);

    pingHealth(COLD_START_TIMEOUT_MS)
      .then(() => {
        if (!cancelled) {
          setOutcome({ attempt, state: 'ready', error: null });
        }
      })
      .catch((thrown: unknown) => {
        if (!cancelled) {
          setOutcome({ attempt, state: 'failed', error: thrown });
        }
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
