import type { LastPerformance, SessionDetail } from '@/api/types';
import type { RepRange } from '@/settings/rep-range';
import type { WeightUnit } from '@/settings/units';
import type { WorkoutCard } from '@/workout/cards';
import {
  suggestForNextSet,
  suggestProgression,
  workingSets,
  type ProgressionSuggestion,
} from './progression';
import {
  isFirstForMuscleGroup,
  suggestWarmups,
  visibleWarmups,
  type WarmupSuggestion,
} from './warmups';

/**
 * One call per card: everything the coach has to say about this exercise.
 *
 * Kept separate from both rule modules because *this* is where the two meet -
 * the warm-up weights are derived from the progression suggestion for working
 * set 1, not from last time's weight directly. If the coach says to add
 * weight, the warm-ups should ramp to the new weight, otherwise the heavy
 * single is a warm-up for a set you are not doing.
 *
 * Still pure: a card, a "last time", the session (for the muscle-group check)
 * and the two settings go in; two suggestions come out. The card component
 * renders it and owns nothing but the dismissal list.
 */
export interface CoachAdvice {
  /** For the next set, or null with no reference for that set number. */
  next: ProgressionSuggestion | null;
  /** Pre-filled warm-up rows, already filtered for what is logged/dismissed. */
  warmups: WarmupSuggestion[];
  /** The range the suggestions were made against, and where it came from. */
  range: RepRange;
  rangeSource: 'plan' | 'setting';
}

export function coachForCard({
  card,
  lastPerformance,
  session,
  defaultRange,
  unit,
  warmupsEnabled,
  dismissedWarmupKeys,
}: {
  card: WorkoutCard;
  lastPerformance: LastPerformance | null;
  session: SessionDetail;
  defaultRange: RepRange;
  unit: WeightUnit;
  warmupsEnabled: boolean;
  dismissedWarmupKeys: readonly string[];
}): CoachAdvice {
  const { range, rangeSource } = rangeForCard(card, defaultRange);

  const next = suggestForNextSet({
    lastPerformance,
    workingSetsSoFar: card.workingSetCount,
    range,
    unit,
  });

  const workingWeightKg = warmupTargetWeightKg({
    lastPerformance,
    range,
    unit,
  });

  const warmups =
    !warmupsEnabled || workingWeightKg === null
      ? []
      : visibleWarmups({
          suggestions: suggestWarmups({
            workingWeightKg,
            equipment: card.exercise.equipment,
            firstForMuscleGroup: isFirstForMuscleGroup(
              session,
              card.exercise.muscleGroup,
            ),
            unit,
          }),
          setsThisExercise: card.sets,
          dismissedKeys: dismissedWarmupKeys,
        });

  return { next, warmups, range, rangeSource };
}

/**
 * The rep range to coach against: the split day's, or the user's default.
 *
 * The plan wins whenever there is one, because the user wrote it down for this
 * exercise on this day. The setting is the fallback for freestyle work and for
 * an exercise added mid-workout, which have no plan row at all.
 */
export function rangeForCard(
  card: WorkoutCard,
  defaultRange: RepRange,
): { range: RepRange; rangeSource: 'plan' | 'setting' } {
  if (card.target) {
    return {
      range: { min: card.target.repsMin, max: card.target.repsMax },
      rangeSource: 'plan',
    };
  }
  return { range: defaultRange, rangeSource: 'setting' };
}

/**
 * The weight the warm-ups ramp towards: the suggestion for **working set 1**.
 *
 * Always set 1, whatever has been logged so far, because that is the set the
 * warm-ups precede. Falls back to last time's first working set when there is
 * no suggestion, and to null when there is no reference at all - which is what
 * suppresses warm-ups for a lift the user has never done.
 */
export function warmupTargetWeightKg({
  lastPerformance,
  range,
  unit,
}: {
  lastPerformance: LastPerformance | null;
  range: RepRange;
  unit: WeightUnit;
}): number | null {
  if (!lastPerformance) return null;
  const first = workingSets(lastPerformance)[0];
  if (!first) return null;
  return suggestProgression({
    lastWeightKg: first.weight,
    lastReps: first.reps,
    range,
    unit,
  }).weightKg;
}
