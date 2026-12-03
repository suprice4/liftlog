import { useSyncExternalStore } from 'react';
import type { SessionExerciseInfo } from '@/api/types';

/**
 * The exercises you added to a session but have not logged a set for yet.
 *
 * **Why this needs a store at all.** The API has no "add an exercise to a
 * session" endpoint, and deliberately so: a session's exercises *are* its
 * sets, derived from the `SetLog` rows, so an exercise you opened and did not
 * lift leaves no trace. That model is right. The consequence is that between
 * "added" and "first set logged" the exercise exists **only on this device**,
 * and the app has to hold it somewhere.
 *
 * **Why not `useState` on the screen, which is what Task 9c did.** Two
 * reasons, and the first one is what shipped as a bug (Task 9e.1):
 *
 * 1. `useState` held only the *id*, and `buildWorkoutCards` then looked the
 *    exercise object up in the session returned by the server - where, for an
 *    unlogged exercise, it can never be. On a split day the `plan` supplied
 *    the object and the card appeared; in a freestyle session there is no
 *    plan, so the card was silently dropped and the exercise could not be
 *    logged at all. The fix is to keep the whole object, not the id.
 * 2. Screen state dies with the screen. Opening an exercise's history and
 *    coming back, or any remount, wiped the list. A module-level store
 *    outlives the component, so the list survives navigation - and, being
 *    outside the query cache, a refetch or an invalidation cannot overwrite
 *    it. That separation is the point: server-derived exercises come from the
 *    cache, locally-added ones come from here, and `buildWorkoutCards` merges
 *    and de-duplicates the two.
 *
 * **Why keyed by session id.** Two sessions must not share a list, and
 * finishing or discarding a workout has to leave nothing behind for the next
 * one - `clearAddedExercises` is called from both paths.
 *
 * `useSyncExternalStore` is React's own API for exactly this shape: a store
 * outside React with a subscribe function and a cheap synchronous snapshot.
 * The same pattern as `useIsOnline` and `useNow`.
 */
type Listener = () => void;

const bySession = new Map<string, readonly SessionExerciseInfo[]>();
const listeners = new Set<Listener>();

/** A stable empty array, so a session with nothing added keeps one snapshot
 *  identity and `useSyncExternalStore` does not see a change every render. */
const EMPTY: readonly SessionExerciseInfo[] = [];

function emit(): void {
  for (const listener of listeners) listener();
}

export function getAddedExercises(
  sessionId: string,
): readonly SessionExerciseInfo[] {
  return bySession.get(sessionId) ?? EMPTY;
}

/**
 * Add one exercise. Idempotent by id, so tapping the same row twice - or
 * adding an exercise that is already on screen - changes nothing and emits
 * nothing.
 */
export function addExercise(
  sessionId: string,
  exercise: SessionExerciseInfo,
): void {
  const current = getAddedExercises(sessionId);
  if (current.some((entry) => entry.id === exercise.id)) return;
  bySession.set(sessionId, [...current, exercise]);
  emit();
}

/** Called when a workout is finished or discarded. */
export function clearAddedExercises(sessionId: string): void {
  if (!bySession.delete(sessionId)) return;
  emit();
}

/** Test-only reset, so one spec cannot leak a list into the next. */
export function resetAddedExercises(): void {
  bySession.clear();
  emit();
}

export function subscribeToAddedExercises(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAddedExercises(
  sessionId: string,
): readonly SessionExerciseInfo[] {
  return useSyncExternalStore(
    subscribeToAddedExercises,
    () => getAddedExercises(sessionId),
    () => EMPTY,
  );
}
