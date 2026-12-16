import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * The order of the exercise cards **in today's workout**, which is not the
 * order of the plan.
 *
 * This is the clearest case in the app of the project's founding rule: *plan
 * and history are separate*. Reordering mid-session is something a lifter does
 * for one obvious reason - the squat rack is busy, so legs move to the end -
 * and that decision is about this hour, not about the split. Writing it back
 * to the split would rewrite the plan for every future session, and (because
 * `SplitDayExercise.orderIndex` is plan data) would be visible on the Splits
 * tab tomorrow. So the order lives here, on the device, keyed by session id,
 * and the server never hears about it.
 *
 * **Why AsyncStorage rather than the module-level-Map-only approach used by
 * `added-exercises.ts`.** An added exercise is lost on app kill and that is
 * acceptable - nothing was lifted. An *order* is different: the session is
 * still running on the server, so after a crash or an iOS memory kill the user
 * comes back to a live workout, and finding their exercises shuffled back to
 * plan order mid-session is a visible regression. One small array per session
 * is cheap to persist, so it is.
 *
 * The store is still a module-level Map read through `useSyncExternalStore`,
 * for the same two reasons as the added-exercise store: it must survive this
 * screen remounting, and it must sit outside the query cache so a refetch of
 * the session cannot overwrite it.
 */
type Listener = () => void;

const STORAGE_PREFIX = 'liftlog.workout.order.';

const bySession = new Map<string, readonly string[]>();
/** Sessions whose stored order has already been read, so a second mount of
 *  the screen does not re-read it - and, more importantly, cannot overwrite a
 *  reorder the user has made since. */
const hydrated = new Set<string>();
const listeners = new Set<Listener>();

/** One shared empty array, so an un-reordered session keeps a stable snapshot
 *  identity and `useSyncExternalStore` does not see a change every render. */
const EMPTY: readonly string[] = [];

function storageKey(sessionId: string): string {
  return `${STORAGE_PREFIX}${sessionId}`;
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function getSessionOrder(sessionId: string): readonly string[] {
  return bySession.get(sessionId) ?? EMPTY;
}

/**
 * Record a new order. Written to memory first and persisted unawaited: the
 * list on screen must move on the same frame as the tap, and the worst case of
 * a failed write is that the order is back to the plan's next launch.
 */
export function setSessionOrder(
  sessionId: string,
  exerciseIds: readonly string[],
): void {
  bySession.set(sessionId, [...exerciseIds]);
  // Hydration is pointless once the user has expressed an order: mark it done
  // so a late read cannot land on top of this.
  hydrated.add(sessionId);
  emit();
  void AsyncStorage.setItem(
    storageKey(sessionId),
    JSON.stringify(exerciseIds),
  ).catch(() => {});
}

/**
 * Read the stored order for a session, once.
 *
 * Returns without touching the store if the session already has an order in
 * memory - either because it was hydrated earlier or because the user has
 * since reordered. That ordering guard is the whole reason this is not just
 * an `AsyncStorage.getItem` in an effect.
 */
export async function hydrateSessionOrder(sessionId: string): Promise<void> {
  if (!sessionId || hydrated.has(sessionId)) return;
  hydrated.add(sessionId);
  try {
    const raw = await AsyncStorage.getItem(storageKey(sessionId));
    const parsed = parseStoredOrder(raw);
    if (parsed.length === 0) return;
    // Still nothing local? Then this read is the newest thing we know.
    if (bySession.has(sessionId)) return;
    bySession.set(sessionId, parsed);
    emit();
  } catch {
    // An unreadable preference is not an error worth showing: the plan order
    // is a perfectly good fallback.
  }
}

/** Called when a workout is finished or discarded. */
export function clearSessionOrder(sessionId: string): void {
  bySession.delete(sessionId);
  hydrated.delete(sessionId);
  emit();
  void AsyncStorage.removeItem(storageKey(sessionId)).catch(() => {});
}

/** Test-only reset, so one spec cannot leak an order into the next. */
export function resetSessionOrderStore(): void {
  bySession.clear();
  hydrated.clear();
  emit();
}

export function subscribeToSessionOrder(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSessionOrder(sessionId: string): readonly string[] {
  return useSyncExternalStore(
    subscribeToSessionOrder,
    () => getSessionOrder(sessionId),
    () => EMPTY,
  );
}

/**
 * The stored value is a string written by some version of this app, so it is
 * untrusted input: anything that is not an array of strings becomes "no stored
 * order" rather than a hole in the type.
 */
export function parseStoredOrder(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

/**
 * The saved order reconciled with the exercises the session actually has.
 *
 * Two rules, and both matter:
 *
 *   - **Ids that no longer exist are dropped.** An exercise can leave the
 *     list between two mounts: its last set was deleted, or the split day was
 *     edited, or it was added locally and the app was killed.
 *   - **Ids that are new go to the end, in their natural order.** "Natural"
 *     is whatever `buildWorkoutCards` produced - plan order, then logged, then
 *     locally added - so an exercise added after a reorder appears where it
 *     was added rather than jumping into the middle of a hand-made order.
 *
 * Pure, and the only place the merge happens, so the awkward cases are cheap
 * to test.
 */
export function mergeSessionOrder(
  saved: readonly string[],
  natural: readonly string[],
): string[] {
  const present = new Set(natural);
  const seen = new Set<string>();
  const kept: string[] = [];
  // De-duplicate as we go: `saved` is parsed from storage, so a repeated id
  // is reachable input, and letting one through would render the same card
  // twice and collide its React key.
  for (const id of saved) {
    if (!present.has(id) || seen.has(id)) continue;
    seen.add(id);
    kept.push(id);
  }
  return [...kept, ...natural.filter((id) => !seen.has(id))];
}

/** The cards, in the merged order. Cards are matched by `exerciseId`. */
export function applyCardOrder<T extends { exerciseId: string }>(
  cards: readonly T[],
  saved: readonly string[],
): T[] {
  if (saved.length === 0) return [...cards];
  const byId = new Map(cards.map((card) => [card.exerciseId, card]));
  const order = mergeSessionOrder(
    saved,
    cards.map((card) => card.exerciseId),
  );
  return order
    .map((id) => byId.get(id))
    .filter((card): card is T => card !== undefined);
}
