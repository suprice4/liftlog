import { MUSCLE_GROUP_ORDER } from '@/api/exercises';
import type { Exercise, MuscleGroup } from '@/api/types';

/**
 * The exercise picker's filtering, as pure functions over a list.
 *
 * All of it is client-side even though `GET /exercises` accepts `search`,
 * `muscleGroup` and `equipment` query params. That is deliberate: the endpoint
 * is deliberately unpaginated because the whole list is 35 defaults plus at
 * most 200 custom lifts, so the app already holds every row in the TanStack
 * Query cache. Typing in the search box then costs no requests and shows no
 * spinner, which is the behaviour you want while standing in a gym on hotel
 * wifi. The server-side filters stay useful for other clients.
 */

export interface PickerFilter {
  search: string;
  /** null = "All". */
  muscleGroup: MuscleGroup | null;
}

/**
 * The exercises a day could still gain: everything visible, minus the ones
 * already on that day.
 *
 * Hiding rather than disabling them is the right call here - the backend has a
 * `@@unique([splitDayId, exerciseId])` constraint, so adding a duplicate is a
 * 409 and there is nothing useful a user could do with a greyed-out row except
 * wonder why it is there.
 */
export function selectablePool(
  exercises: readonly Exercise[],
  alreadyOnDayIds: readonly string[],
): Exercise[] {
  const excluded = new Set(alreadyOnDayIds);
  return exercises.filter((exercise) => !excluded.has(exercise.id));
}

/**
 * The muscle-group chips to show: only the groups that actually occur in the
 * pool, in the app's reading order (push, pull, legs, then the rest).
 *
 * Deriving them from the data instead of rendering the whole enum is what
 * stops a FOREARMS chip that filters to nothing. The default library has no
 * forearm lift, so the static version would ship a dead button on day one.
 */
export function availableMuscleGroups(
  pool: readonly Exercise[],
): MuscleGroup[] {
  const present = new Set(pool.map((exercise) => exercise.muscleGroup));
  return MUSCLE_GROUP_ORDER.filter((group) => present.has(group));
}

/**
 * Apply the search box and the active chip.
 *
 * Search is a case-insensitive substring match on the name, not a fuzzy or
 * prefix match: "press" should find "Incline Dumbbell Press", and "db" should
 * not find "Dumbbell Bench Press" by accident.
 *
 * Results are sorted with custom exercises first, then alphabetically. The
 * user's own lifts are the ones they are hunting for - a default is easy to
 * find because they remember its exact name.
 */
export function applyPickerFilter(
  pool: readonly Exercise[],
  filter: PickerFilter,
): Exercise[] {
  const needle = filter.search.trim().toLowerCase();

  return pool
    .filter((exercise) => {
      if (filter.muscleGroup && exercise.muscleGroup !== filter.muscleGroup) {
        return false;
      }
      if (needle && !exercise.name.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

/**
 * Whether to offer "Can't find it? Create '<search>'".
 *
 * Only once something has been typed, and only when it is a plausible name -
 * the backend caps the name at 200 characters, and a single character is
 * almost always a half-finished word rather than a lift.
 */
export function canOfferCreate(search: string): boolean {
  const trimmed = search.trim();
  return trimmed.length >= 2 && trimmed.length <= 200;
}

/**
 * What the picker's footer should show.
 *
 * Creating an exercise is a POST whose id the server assigns, so unlike
 * logging a set there is no idempotency key and it cannot be safely queued
 * offline - a retry could leave a second row. So being offline is worth
 * *warning* about.
 *
 * It is not worth **blocking** on, and the first version of this got that
 * wrong. It hid the create row entirely while `onlineManager` said offline,
 * and the device then proved why that is the wrong shape: NetInfo's default
 * reachability probe reported failure on a working connection, so the flag was
 * stuck false and creating an exercise became impossible, with a grey sentence
 * where the button used to be and no way to override it.
 *
 * The rule that follows: **a connectivity flag may warn, never disable.** It
 * is a guess about the world, and a wrong guess must still leave the user a
 * way through. The attempt either succeeds - the flag was wrong - or fails
 * with a real error the user can read. Both beat a dead control.
 */
export type CreateFooterState = 'hidden' | 'offer' | 'offerWithWarning';

export function createFooterState(
  search: string,
  online: boolean,
): CreateFooterState {
  if (!canOfferCreate(search)) return 'hidden';
  return online ? 'offer' : 'offerWithWarning';
}
