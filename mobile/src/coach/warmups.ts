import type {
  Equipment,
  MuscleGroup,
  SessionDetail,
  SessionSet,
} from '@/api/types';
import {
  displayToKg,
  formatWeightValue,
  kgToDisplay,
  roundTo,
  UNIT_LABELS,
  WEIGHT_STEP,
  type WeightUnit,
} from '@/settings/units';

/**
 * Warm-up suggestions: what to put on the bar before the working sets.
 *
 * **The rules, in full, because they are opinions and should be auditable.**
 *
 *  1. The working weight is the coach's suggestion for *working set 1*, or
 *     last time's set 1 when there is no suggestion. No reference at all means
 *     no warm-ups: the app will not guess a warm-up for a weight it does not
 *     know.
 *  2. **First exercise for this muscle group today** gets two warm-ups,
 *     **50% × 4-6** and **87.5% × 1**. Anything later in the session gets only
 *     the **87.5% × 1**. The reasoning is that the general warm-up is per
 *     muscle group, not per exercise - by the time you reach incline bench,
 *     your chest is warm and the first light set is wasted work - while the
 *     heavy single is a *potentiation* set for this specific movement, so it
 *     earns its place every time.
 *  3. Every weight is rounded to the loadable step (2.5 kg / 5 lb), in the
 *     user's own unit, because a warm-up you cannot load is not a suggestion.
 *  4. **Barbell lifts never go below the bar** (20 kg / 45 lb). 50% of a 35 kg
 *     bench is 17.5 kg, which does not exist.
 *  5. Any warm-up that rounds to zero or less, or to the working weight or
 *     more, is dropped rather than shown. A "warm-up" at your working weight
 *     is a working set, and one at 0 kg is noise.
 *  6. **Bodyweight exercises get none.** There is no weight to ramp.
 *
 * Two percentages, not five, and that is deliberate: a four-step ramp is right
 * for a 1RM attempt and wrong for the third set of a Tuesday. The 50% set is
 * the one that gets blood into the muscle; the 87.5% single is the one that
 * makes the first working set feel light.
 *
 * Nothing here ever logs anything. A suggestion is a pre-filled row with a
 * button on it; auto-logging sets the user did not do would corrupt the one
 * thing this app is for.
 */

/** The percentages, in the order they should be performed. */
const WARMUP_STEPS = [
  { percent: 0.5, reps: 5, repsLabel: '4–6', generalWarmup: true },
  { percent: 0.875, reps: 1, repsLabel: '1', generalWarmup: false },
] as const;

/** An empty barbell: 20 kg, which is 45 lb in a gym that thinks in pounds.
 *  Not a conversion of each other, like the stepper increments - a US bar is
 *  45 lb (20.4 kg) and a metric bar is 20 kg, and each gym has one of them. */
export const BAR_WEIGHT: Record<WeightUnit, number> = { kg: 20, lb: 45 };

export interface WarmupSuggestion {
  /** Stable across renders, so a dismissal can be remembered by it. */
  key: string;
  weightKg: number;
  /** What one tap logs. The middle of `repsLabel` for the 4-6 set. */
  reps: number;
  /** "4–6" or "1" - a range is honest about a warm-up's precision. */
  repsLabel: string;
  /** 0.5 or 0.875, for the accessibility label. */
  percent: number;
}

export function suggestWarmups({
  workingWeightKg,
  equipment,
  firstForMuscleGroup,
  unit,
}: {
  workingWeightKg: number;
  equipment: Equipment;
  firstForMuscleGroup: boolean;
  unit: WeightUnit;
}): WarmupSuggestion[] {
  if (equipment === 'BODYWEIGHT') return [];
  if (!(workingWeightKg > 0)) return [];

  const floorKg = usesBar(equipment) ? barWeightKg(unit) : 0;
  const suggestions: WarmupSuggestion[] = [];

  for (const step of WARMUP_STEPS) {
    if (step.generalWarmup && !firstForMuscleGroup) continue;

    const rounded = roundToStep(workingWeightKg * step.percent, unit);
    const weightKg = Math.max(rounded, floorKg);

    // Rule 5. Both ends: nothing to load, or heavy enough that it is a
    // working set wearing a warm-up label.
    if (weightKg <= 0 || weightKg >= workingWeightKg) continue;

    suggestions.push({
      key: `warmup-${step.percent}`,
      weightKg,
      reps: step.reps,
      repsLabel: step.repsLabel,
      percent: step.percent,
    });
  }

  return suggestions;
}

/**
 * Round to the loadable step **in the user's unit**, then store kilograms.
 *
 * The round trip through the display unit is the point: rounding 0.5 × 100 kg
 * to the nearest 5 lb would give a number no metric rack can make, and
 * rounding a pounds user's warm-up to 2.5 kg gives 93.5 lb.
 */
export function roundToStep(weightKg: number, unit: WeightUnit): number {
  const step = WEIGHT_STEP[unit];
  const display = kgToDisplay(weightKg, unit);
  const snapped = roundTo(Math.round(display / step) * step, 2);
  return displayToKg(snapped, unit);
}

/** The empty bar, in kilograms, for whichever bar this user has. */
export function barWeightKg(unit: WeightUnit): number {
  return displayToKg(BAR_WEIGHT[unit], unit);
}

/**
 * Which equipment has a bar with a weight of its own.
 *
 * Only `BARBELL`. A Smith machine's carriage weight varies from 6 kg to 30 kg
 * by machine and is not knowable from here, so pretending it is 20 kg would be
 * a made-up floor - worse than no floor, because it would silently raise every
 * warm-up. Dumbbells, cables and machines start at their own smallest
 * increment, which rule 5 already handles.
 */
function usesBar(equipment: Equipment): boolean {
  return equipment === 'BARBELL';
}

/* ------------------------------------------------- "first one today" check */

/**
 * The muscle groups that already have a **working** set in this session.
 *
 * Warm-ups do not count, for the same reason they do not count towards
 * "started": a muscle group you have only warmed up is not warm in the sense
 * that matters here - you have done no work on it yet.
 */
export function muscleGroupsWorked(session: SessionDetail): Set<MuscleGroup> {
  const groups = new Set<MuscleGroup>();
  for (const entry of session.exercises) {
    if (entry.sets.some((set) => !set.isWarmup)) {
      groups.add(entry.exercise.muscleGroup);
    }
  }
  return groups;
}

/**
 * True when nothing in this session has worked this muscle group yet.
 *
 * The worked example from the task: fly (chest) -> shoulder press (shoulders)
 * -> incline bench (chest) gives **full, full, single**. The first two open
 * their group, the third finds chest already worked and gets the heavy single
 * only. Note that it depends on *working sets logged so far*, so it is
 * evaluated per render rather than once per session - which is correct: an
 * exercise opened before its group has been worked, and logged after,
 * legitimately changes answer.
 */
export function isFirstForMuscleGroup(
  session: SessionDetail,
  muscleGroup: MuscleGroup,
): boolean {
  return !muscleGroupsWorked(session).has(muscleGroup);
}

/* -------------------------------------------------------------- visibility */

/**
 * The suggestions still worth showing for one exercise.
 *
 * Three ways a row disappears:
 *
 *   - **A working set is logged.** Past that point warm-ups are behind you,
 *     and this is also what makes "they disappear once logged" true for the
 *     common case of warming up and then starting.
 *   - **It was logged.** Matched on weight, because the logged set is the one
 *     the row created - the row's own weight is what the tap sent.
 *   - **It was dismissed.** Tapping × is a complete answer and the app should
 *     not keep asking.
 */
export function visibleWarmups({
  suggestions,
  setsThisExercise,
  dismissedKeys,
}: {
  suggestions: readonly WarmupSuggestion[];
  setsThisExercise: readonly SessionSet[];
  dismissedKeys: readonly string[];
}): WarmupSuggestion[] {
  if (setsThisExercise.some((set) => !set.isWarmup)) return [];
  const dismissed = new Set(dismissedKeys);
  const loggedWeights = new Set(
    setsThisExercise.filter((set) => set.isWarmup).map((set) => set.weight),
  );
  return suggestions.filter(
    (suggestion) =>
      !dismissed.has(suggestion.key) && !loggedWeights.has(suggestion.weightKg),
  );
}

/** "Warm-up · 50 kg × 4–6". */
export function describeWarmup(
  suggestion: WarmupSuggestion,
  unit: WeightUnit,
): string {
  return `${formatWeightValue(suggestion.weightKg, unit)} ${
    UNIT_LABELS[unit]
  } × ${suggestion.repsLabel}`;
}
