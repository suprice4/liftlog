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
 * **The third group takes whole exercise objects, not ids, and that is the
 * Task 9e.1 fix.** It used to take ids and look each one up in the session
 * returned by the server - which, for an exercise with no sets, cannot
 * contain it. On a split day the `plan` happened to supply the object and the
 * card appeared anyway; in a freestyle session there is no plan, so every
 * added exercise was silently dropped and could never be logged. The caller
 * now owns the objects (`src/workout/added-exercises.ts`), so this function
 * needs nothing from the server to render the card.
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
  /**
   * Exercises added to this session locally, which may not be logged yet.
   * Whole objects, because an unlogged exercise is in no server response.
   */
  addedExercises: readonly SessionExerciseInfo[] = [],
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

  // 3. Local placeholders, in the order they were added. De-duplicated
  //    against the two groups above, so an exercise that has since been
  //    logged - or that was in the plan all along - is not a second card.
  for (const added of addedExercises) {
    if (seen.has(added.id)) continue;
    seen.add(added.id);
    // Prefer the server's copy of the exercise when there is one: it is the
    // same five fields, but it is the one the rest of the session is built
    // from. The local object is what makes the card renderable at all.
    const entry = logged.get(added.id);
    cards.push(
      makeCard({
        exercise: entry?.exercise ?? added,
        target: null,
        sets: entry?.sets ?? [],
      }),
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

/* ------------------------------------------------------------------ status */

/**
 * Where this exercise stands, as three states.
 *
 * - `notStarted` - nothing logged, or warm-ups only.
 * - `started` - at least one **working** set. Warm-ups deliberately do not
 *   count: a warm-up is preparation, and an exercise you have only warmed up
 *   for is one you have not done yet. Counting them would make the "what is
 *   still left on this day" read wrong in exactly the situation the user is in
 *   when they look at it.
 * - `done` - the plan's `targetSets` working sets are in. **Only reachable
 *   with a plan.** A freestyle or mid-workout-added exercise has no target, so
 *   there is no number that would make it finished, and claiming otherwise
 *   would be the app inventing a goal the user never set.
 */
export type ExerciseStatus = 'notStarted' | 'started' | 'done';

export function exerciseStatus(card: WorkoutCard): ExerciseStatus {
  if (card.isDone) return 'done';
  return card.workingSetCount > 0 ? 'started' : 'notStarted';
}

/**
 * The words a screen reader says, and the words next to the icon.
 *
 * The status is shown as an **icon plus a colour plus this label**, never as a
 * colour alone: red/green is the single most common accessibility failure in
 * fitness apps, and roughly one man in twelve cannot read it.
 */
export const STATUS_LABELS: Record<ExerciseStatus, string> = {
  notStarted: 'Not started',
  started: 'In progress',
  done: 'Done',
};

/* ------------------------------------------------------------------ counts */

export interface SessionSetCounts {
  /** Every set, warm-ups included. */
  total: number;
  /** Working sets only - the number that means anything for volume. */
  working: number;
}

/**
 * How much has been logged in this session, counted from the server's own
 * copy of it.
 *
 * Not taken from `session.workingSetCount`, even though the backend sends
 * one: the header shows both numbers, the warm-up total has no field, and
 * deriving both from the same array means they can never disagree with the
 * cards below them.
 */
export function countSessionSets(session: SessionDetail): SessionSetCounts {
  let total = 0;
  let working = 0;
  for (const entry of session.exercises) {
    for (const set of entry.sets) {
      total += 1;
      if (!set.isWarmup) working += 1;
    }
  }
  return { total, working };
}

/** "12 sets · 9 working", or "No sets yet". */
export function describeSetCounts(counts: SessionSetCounts): string {
  if (counts.total === 0) return 'No sets yet';
  const sets = `${counts.total} ${counts.total === 1 ? 'set' : 'sets'}`;
  return `${sets} · ${counts.working} working`;
}
