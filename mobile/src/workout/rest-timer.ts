/**
 * The rest timer, computed from a timestamp rather than counted down.
 *
 * The naive version keeps a `seconds` in state and subtracts one per
 * `setInterval` tick. It is wrong on a phone, and wrong in the way that
 * matters: iOS throttles and then suspends timers in a backgrounded app, so
 * putting the phone in your pocket for 90 seconds - the entire point of a rest
 * timer - leaves the countdown showing 80 when you pull it out.
 *
 * So the state is the *start time*, and the remaining time is derived from the
 * wall clock on every render. The interval exists only to trigger re-renders;
 * missing ticks costs nothing, because the next one recomputes from scratch.
 * The same trick fixes the session's elapsed time.
 *
 * Everything here is a pure function of (timestamp, now), which is also why it
 * is testable without fake timers.
 */

export interface RestTimerState {
  /** `Date.now()` when the timer was started, or null when idle. */
  startedAtMs: number | null;
  /** Total length, after any ± adjustments. */
  durationSeconds: number;
}

/** Whole seconds left, floored at zero. Zero also means "finished". */
export function remainingSeconds(timer: RestTimerState, nowMs: number): number {
  if (timer.startedAtMs === null) return 0;
  const elapsed = (nowMs - timer.startedAtMs) / 1000;
  // Ceil, so a timer started at t=0 reads "90" rather than "89" immediately,
  // and only shows 0 when the rest is genuinely over.
  //
  // Clamped at both ends. Zero is obvious; the upper clamp is for a clock that
  // moved *backwards* - an NTP correction, or the user changing the device
  // time mid-rest - which would otherwise make `elapsed` negative and show a
  // countdown longer than the rest itself.
  return Math.min(
    timer.durationSeconds,
    Math.max(0, Math.ceil(timer.durationSeconds - elapsed)),
  );
}

/** 0..1, for the progress bar. 1 = just started. */
export function remainingFraction(
  timer: RestTimerState,
  nowMs: number,
): number {
  if (timer.startedAtMs === null || timer.durationSeconds <= 0) return 0;
  return Math.min(
    1,
    Math.max(0, remainingSeconds(timer, nowMs) / timer.durationSeconds),
  );
}

export function isRunning(timer: RestTimerState, nowMs: number): boolean {
  return timer.startedAtMs !== null && remainingSeconds(timer, nowMs) > 0;
}

/**
 * The ±15s buttons.
 *
 * They change the *duration*, not the start time, so "+15s" adds 15 seconds to
 * what is left however long ago the timer started. Clamped to a 15s floor
 * rather than to zero: a timer the user has just shortened to 0 should be
 * skipped, not left sitting at zero pretending to run, and the UI has a Skip
 * button for that.
 */
export const REST_ADJUST_SECONDS = 15;
const MIN_DURATION_SECONDS = 15;
const MAX_DURATION_SECONDS = 15 * 60;

export function adjustDuration(
  timer: RestTimerState,
  deltaSeconds: number,
): RestTimerState {
  return {
    ...timer,
    durationSeconds: Math.min(
      MAX_DURATION_SECONDS,
      Math.max(MIN_DURATION_SECONDS, timer.durationSeconds + deltaSeconds),
    ),
  };
}

/** "1:30", "0:05", "12:00". */
export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Elapsed session time, same wall-clock reasoning: "1:04:12" or "12:30". */
export function formatElapsed(startedAtIso: string, nowMs: number): string {
  const startedAtMs = Date.parse(startedAtIso);
  if (Number.isNaN(startedAtMs)) return '';
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** "1 h 4 min" / "48 min" / "35 s", for the finish summary. */
export function formatDuration(totalSeconds: number | null): string {
  if (totalSeconds === null || totalSeconds < 0) return '—';
  if (totalSeconds < 60) return `${Math.floor(totalSeconds)} s`;
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
