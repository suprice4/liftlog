import type { LastPerformance, SessionSet } from '@/api/types';
import type { ProgressionSuggestion } from '@/coach/progression';

/**
 * What the weight and reps fields start on when you walk up to the bar.
 *
 * This is the single highest-value piece of logic on the screen. Logging a set
 * should be one tap, and it is one tap only if the fields already hold what
 * you are about to do. The order of preference:
 *
 *   0. **An unfinished warm-up ramp.** If the last thing logged was a warm-up,
 *      carry it forward whatever else says - the next row is still part of the
 *      ramp, and jumping the field to the working weight mid-ramp fights the
 *      user.
 *   1. **The coach's suggestion for this set**, when there is one.
 *   2. **The last set you logged for this exercise in this session.** Mid-
 *      workout, the next set is otherwise almost always the same as the last.
 *   3. **Last time's working set in the same position.** Starting the first
 *      set of an exercise, the useful default is what you opened with last
 *      time.
 *   4. **Nothing.** First time doing the lift; an empty field is honest.
 *
 * Warm-ups are included in rules 0 and 2 (you did just lift that, and the next
 * set being a jump is normal) but excluded from rule 3, where the question is
 * "what is my working weight for set n", and a 20 kg bar warm-up is a terrible
 * answer to it.
 *
 * **Rule 1 is a reversal, and a deliberate one.** This module used to say that
 * "the app is a log, not a coach, so it does not add weight for you", and
 * ranked last time's numbers above any advice. That was the right stance while
 * there was no coach. With one, a suggestion the user has to retype is just
 * advice, and a suggestion already in the field is one tap - which is the
 * entire value of computing it. The suggestion is still only ever a starting
 * value in an editable field; nothing is logged without a tap.
 *
 * The lower rules still carry real weight, because the coach returns null more
 * often than it appears to: a lift with no history at all, and every set past
 * the end of last time's working sets.
 */

export interface Prefill {
  /** Kilograms, as stored. The input converts for display. */
  weightKg: number;
  reps: number;
}

export function prefillForNextSet({
  setsThisSession,
  lastPerformance,
  suggestion = null,
}: {
  /** Every set logged for this exercise in this session, in setNumber order. */
  setsThisSession: readonly SessionSet[];
  /** The batch endpoint's answer for this exercise, or null for a first time. */
  lastPerformance: LastPerformance | null;
  /**
   * The coach's suggestion for this set, when it has one. Optional so that a
   * caller with no coach - and every existing test - keeps the old ladder.
   */
  suggestion?: ProgressionSuggestion | null;
}): Prefill | null {
  const previous = setsThisSession.at(-1);

  // 0. Mid-ramp: the next row belongs to the warm-up, not the working set.
  if (previous?.isWarmup) {
    return { weightKg: previous.weight, reps: previous.reps };
  }

  // 1. The coach, when it has something to say about this set.
  if (suggestion) {
    return { weightKg: suggestion.weightKg, reps: suggestion.targetReps };
  }

  // 2. Carry the last set forward.
  if (previous) {
    return { weightKg: previous.weight, reps: previous.reps };
  }

  if (!lastPerformance) return null;

  // 3. Last time's working set in this position. `setsThisSession` is empty
  //    here, so the position is always the first working set - but the
  //    expression is written in terms of the count so the rule still reads
  //    correctly, and still holds if rule 1 is ever narrowed to working sets.
  const working = lastPerformance.sets.filter((set) => !set.isWarmup);
  if (working.length === 0) return null;

  const position = setsThisSession.filter((set) => !set.isWarmup).length;
  // Past the end - last time was a shorter session - fall back to its final
  // working set rather than returning nothing.
  const match = working[position] ?? working.at(-1);
  if (!match) return null;

  return { weightKg: match.weight, reps: match.reps };
}

/**
 * The next set number the server will assign: one past the highest logged.
 *
 * Derived rather than counted, because deleting a set renumbers the ones above
 * it, so "length + 1" and "max + 1" agree today - and if they ever disagree,
 * the server's own rule is max + 1. Shown in the input row so the user can see
 * which set they are about to log.
 */
export function nextSetNumber(setsThisSession: readonly SessionSet[]): number {
  return (
    setsThisSession.reduce(
      (highest, set) => Math.max(highest, set.setNumber),
      0,
    ) + 1
  );
}
