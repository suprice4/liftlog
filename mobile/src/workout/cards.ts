import type {
  SessionDetail,
  SessionExerciseInfo,
  SessionSet,
} from '@/api/types';

/**
 * The order of the cards on the active workout screen.
 *
 * Three groups, in this order:
 *
 *   1. **Planned exercises**, in the split day's order. They come first even
 *      when nothing has been logged yet, because that is the list the user is
 *      working through - a card that only appears after its first set is
 *      useless as a plan.
 *   2. **Unplanned exercises that have sets**, in the order they were first
 *      logged. The server already returns `exercises` in that order, so this
 *      is a filter, not a sort.
 *   3. **Exercises added to the screen mid-workout but not yet logged.** These
 *      exist only on the client: the API has no "add an exercise to a session"
 *      endpoint, because a session's exercises *are* its sets. So an exercise
 *      picked mid-workout is a local placeholder until the first set makes it
 *      real. That is the right model - an exercise you opened and did not
 *      lift should leave no trace - but it does mean these cards do not
 *      survive the app being killed. Called out in LEARNING.md.
 *
 * `plan` is only present while the session is active *and* its split day still
 * exists, so a finished session or a deleted day degrades to "everything is
 * unplanned", which is exactly right.
 */

export interface WorkoutCard {
  exerciseId: string;
  exercise: SessionExerciseInfo;
  /** Null for an unplanned exercise. */
  target: { sets: number; repsMin: number; repsMax: number } | null;
  /** This session's sets for this exercise, in setNumber order. */
  sets: SessionSet[];
  /** Non-warm-up sets, which is what counts towards the target. */
  workingSetCount: number;
  /** True once the planned number of working sets is in. */
  isDone: boolean;
  /** True for a local placeholder with nothing logged yet. */
  isPlaceholder: boolean;
}

export function buildWorkoutCards(
  session: SessionDetail,
  /** Exercise ids added on this screen that may not be logged yet. */
  addedExerciseIds: readonly string[] = [],
): WorkoutCard[] {
  const logged = new Map(
    session.exercises.map((entry) => [entry.exercise.id, entry]),
  );
  const cards: WorkoutCard[] = [];
  const seen = new Set<string>();

  // 1. The plan, in plan order.
  for (const entry of session.plan ?? []) {
    const id = entry.exercise.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const sets = logged.get(id)?.sets ?? [];
    cards.push(
      makeCard({
        exercise: logged.get(id)?.exercise ?? toInfo(entry.exercise),
        target: {
          sets: entry.targetSets,
          repsMin: entry.targetRepsMin,
          repsMax: entry.targetRepsMax,
        },
        sets,
      }),
    );
  }

  // 2. Everything else that has sets, in first-logged order.
  for (const entry of session.exercises) {
    if (seen.has(entry.exercise.id)) continue;
    seen.add(entry.exercise.id);
    cards.push(
      makeCard({ exercise: entry.exercise, target: null, sets: entry.sets }),
    );
  }

  // 3. Local placeholders, in the order they were added.
  for (const id of addedExerciseIds) {
    if (seen.has(id)) continue;
    const entry = logged.get(id);
    // An id with no exercise anywhere is dropped rather than rendered as a
    // nameless card; the picker only ever supplies ids it has an object for,
    // so this is belt and braces.
    if (!entry) continue;
    seen.add(id);
    cards.push(
      makeCard({ exercise: entry.exercise, target: null, sets: entry.sets }),
    );
  }

  return cards;
}

function makeCard({
  exercise,
  target,
  sets,
}: {
  exercise: SessionExerciseInfo;
  target: WorkoutCard['target'];
  sets: readonly SessionSet[];
}): WorkoutCard {
  const ordered = [...sets].sort((a, b) => a.setNumber - b.setNumber);
  const workingSetCount = ordered.filter((set) => !set.isWarmup).length;

  return {
    exerciseId: exercise.id,
    exercise,
    target,
    sets: ordered,
    workingSetCount,
    isDone: target !== null && workingSetCount >= target.sets,
    isPlaceholder: ordered.length === 0,
  };
}

/** "2/3 sets", or just the count when there is no plan to compare against. */
export function describeProgress(card: WorkoutCard): string {
  if (card.target) return `${card.workingSetCount}/${card.target.sets} sets`;
  if (card.workingSetCount === 0) return 'No sets yet';
  return card.workingSetCount === 1 ? '1 set' : `${card.workingSetCount} sets`;
}

/**
 * The plan's own exercise ids, used to seed the "last time" batch request
 * before any set has been logged.
 */
export function cardExerciseIds(cards: readonly WorkoutCard[]): string[] {
  return cards.map((card) => card.exerciseId);
}

function toInfo(exercise: {
  id: string;
  name: string;
  muscleGroup: SessionExerciseInfo['muscleGroup'];
  equipment: SessionExerciseInfo['equipment'];
  isCustom: boolean;
}): SessionExerciseInfo {
  // PlanExerciseDto and SessionExerciseInfoDto are the same four fields plus
  // the id; they are separate DTOs on the server, so the structural copy keeps
  // one of them from leaking into the other's type.
  return {
    id: exercise.id,
    name: exercise.name,
    muscleGroup: exercise.muscleGroup,
    equipment: exercise.equipment,
    isCustom: exercise.isCustom,
  };
}
