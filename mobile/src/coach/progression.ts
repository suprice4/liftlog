import type { LastPerformance, LastPerformanceSet } from '@/api/types';
import type { RepRange } from '@/settings/rep-range';
import {
  formatWeightValue,
  stepWeight,
  displayToKg,
  kgToDisplay,
  UNIT_LABELS,
  type WeightUnit,
} from '@/settings/units';

/**
 * The progression coach: **double progression**, per exercise, per set.
 *
 * The rule, in one sentence: inside a rep range, add reps until you reach the
 * top of it, then add weight and drop back to the bottom. It is the standard
 * beginner-to-intermediate progression because it answers the only question a
 * lifter has while loading the bar - *what should this set be?* - from one
 * fact the app already holds, with no extra bookkeeping, no 1RM estimate and
 * no mesocycle model.
 *
 * **Everything here is parameterised by the rep range, and that is the design
 * decision worth defending.** Nothing in this module knows that 8-12 is a
 * common range; it works the same for 3-5 and for 15-20. That is what makes it
 * honest: the range is a training decision, so it comes from the split day
 * when there is one (`targetRepsMin`/`targetRepsMax`) and from one setting
 * when there is not. Hard-coding a range here would have turned a coach into
 * an opinion.
 *
 * **Why it compares same-numbered sets.** Fatigue is the whole reason a lifter
 * does 8, 8, 7 rather than 8, 8, 8. Comparing set 3 against last time's set 1
 * would demand a rep that nobody hits on a third set, and the app would be
 * wrong in the one direction that makes a coach useless - always asking for
 * more. So set k is compared with last time's working set k, and warm-ups are
 * ignored on both sides: they are not attempts at the range.
 *
 * It is all pure. No React, no cache, no clock - the input is "what I did last
 * time" and a range, and the output is a suggestion. That is what makes every
 * rule table-testable, and it is why the whole of Part B's logic is in
 * `src/coach/` rather than inside the card that renders it.
 */

export type ProgressionKind =
  /** Hit the top of the range: add a step and reset to the bottom. */
  | 'addWeight'
  /** One rep short of the top: get it, and the weight moves next session. */
  | 'oneMoreRep'
  /** Inside the range: one more rep than last time. */
  | 'beatLastTime'
  /** Below the range - too heavy, or a bad day. Same weight, hit the bottom. */
  | 'aimForMin';

export interface ProgressionSuggestion {
  kind: ProgressionKind;
  /** Kilograms, as everything is. Equal to `lastWeightKg` unless `addWeight`. */
  weightKg: number;
  targetReps: number;
  /** What the comparison was against, so the UI can show it. */
  lastWeightKg: number;
  lastReps: number;
  /** The range the rule was applied with, for the accessibility label. */
  range: RepRange;
}

/**
 * The suggestion for one set, from last time's same-numbered working set.
 *
 * The four rules, from last time's reps R at weight W:
 *
 *   R >= max         -> add a step, target the bottom of the range
 *   R == max - 1     -> same weight, target the top (then the weight moves)
 *   min <= R < max-1 -> same weight, R + 1
 *   R < min          -> same weight, target the bottom
 *
 * They are exhaustive and mutually exclusive for any `min <= max`, including a
 * single-number range (a 5x5 programme), where `min <= R < max - 1` is
 * unreachable and three rules remain: `R >= max` adds weight, `R == max - 1`
 * asks for the number again at the same weight, and anything lower aims for
 * it. Note that the middle one does fire there - for `min = max = 5` and four
 * reps, `R == max - 1` is true, so the lifter is told "one more rep, then add
 * weight next time" rather than "below the range". Same weight and same
 * target either way; only the hint differs, and that one is the better
 * sentence for someone who got 4 of 5.
 */
export function suggestProgression({
  lastWeightKg,
  lastReps,
  range,
  unit,
}: {
  lastWeightKg: number;
  lastReps: number;
  range: RepRange;
  unit: WeightUnit;
}): ProgressionSuggestion {
  const base = { lastWeightKg, lastReps, range };

  if (lastReps >= range.max) {
    return {
      ...base,
      kind: 'addWeight',
      weightKg: addOneStep(lastWeightKg, unit),
      targetReps: range.min,
    };
  }
  if (lastReps === range.max - 1) {
    return {
      ...base,
      kind: 'oneMoreRep',
      weightKg: lastWeightKg,
      targetReps: range.max,
    };
  }
  if (lastReps >= range.min) {
    return {
      ...base,
      kind: 'beatLastTime',
      weightKg: lastWeightKg,
      targetReps: lastReps + 1,
    };
  }
  return {
    ...base,
    kind: 'aimForMin',
    weightKg: lastWeightKg,
    targetReps: range.min,
  };
}

/**
 * One stepper press heavier: 2.5 kg or 5 lb, whichever unit the user thinks
 * in.
 *
 * Deliberately routed through the *display* unit and `stepWeight`, the same
 * function the + button uses, for two reasons. It keeps a pounds user on
 * pound-sized jumps (a 2.5 kg suggestion would read as 5.5 lb and be
 * unloadable), and it snaps onto the step grid, so last time's 61.2 kg
 * suggests 62.5 rather than 63.7. Users load plates, not offsets.
 */
export function addOneStep(weightKg: number, unit: WeightUnit): number {
  const stepped = stepWeight(kgToDisplay(weightKg, unit), unit, 1);
  return displayToKg(stepped, unit);
}

/**
 * The suggestion for the next set of an exercise.
 *
 * `workingSetsSoFar` is how many working sets are already logged *this*
 * session, so the next one is at that index in last time's working sets. No
 * set k last time - a longer session than last time - means no suggestion for
 * it: the honest answer is "you are past what you have a reference for", and
 * the 9c prefill still carries the previous set forward.
 */
export function suggestForNextSet({
  lastPerformance,
  workingSetsSoFar,
  range,
  unit,
}: {
  lastPerformance: LastPerformance | null;
  workingSetsSoFar: number;
  range: RepRange;
  unit: WeightUnit;
}): ProgressionSuggestion | null {
  if (!lastPerformance) return null;
  const working = workingSets(lastPerformance);
  const match = working[workingSetsSoFar];
  if (!match) return null;
  return suggestProgression({
    lastWeightKg: match.weight,
    lastReps: match.reps,
    range,
    unit,
  });
}

/** Last time's working sets, in order. Warm-ups are not attempts at a range. */
export function workingSets(
  lastPerformance: LastPerformance,
): LastPerformanceSet[] {
  return lastPerformance.sets.filter((set) => !set.isWarmup);
}

/**
 * "Last: 50 kg × 5 → aim 6", or "Last: 50 kg × 8 → try 52.5 kg × 8".
 *
 * Last time's numbers come first on purpose: the fact is what the lifter
 * trusts, and the arrow is the app's opinion about it. A suggestion shown
 * without its evidence is just a number to argue with.
 */
export function describeProgression(
  suggestion: ProgressionSuggestion,
  unit: WeightUnit,
): string {
  const last = `Last: ${formatWeightValue(suggestion.lastWeightKg, unit)} ${
    UNIT_LABELS[unit]
  } × ${suggestion.lastReps}`;

  if (suggestion.kind === 'addWeight') {
    return `${last} → try ${formatWeightValue(suggestion.weightKg, unit)} ${
      UNIT_LABELS[unit]
    } × ${suggestion.targetReps}`;
  }
  return `${last} → aim ${suggestion.targetReps}`;
}

/** The short "why", shown under the numbers. One line, no hedging. */
export const PROGRESSION_HINTS: Record<ProgressionKind, string> = {
  addWeight: 'Top of the range last time - add weight.',
  oneMoreRep: 'One more rep, then add weight next time.',
  beatLastTime: 'Beat last time by a rep.',
  aimForMin: 'Below the range - same weight, aim for the bottom.',
};
