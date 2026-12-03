import { useSyncExternalStore } from 'react';
import type { LogSetInput } from '@/api/sessions';

/**
 * Sets whose POST failed, held until the user deals with them.
 *
 * **Why a store and not the screen's error banner.** A set is logged through
 * `mutate(input, { onError })`, and those per-call callbacks live on the
 * *observer* that `useMutation` creates - not on the mutation. If the screen
 * unmounts, or re-renders in a way that drops the observer, the mutation keeps
 * running (which is what makes offline queueing work) but its `onError` never
 * fires. A set could therefore fail silently: queued, retried, given up on,
 * and never mentioned. Task 9e.1's device report - "the sets disappeared and
 * were never logged" - is exactly what that looks like from the gym.
 *
 * So the failure is recorded in the mutation's **own** options
 * (`logSetMutationOptions`), which belong to the mutation and run wherever it
 * finishes, and written here. The screen then renders this store. A set can
 * now fail while nobody is looking and still be waiting when you come back.
 *
 * Keyed by session, cleared when the workout ends, and keyed *within* a
 * session by the set's client-generated id - so a retry of the same set
 * replaces its own entry instead of stacking up, and a success removes it.
 */
export interface FailedSet {
  input: LogSetInput;
  message: string;
}

type Listener = () => void;

const bySession = new Map<string, readonly FailedSet[]>();
const listeners = new Set<Listener>();
const EMPTY: readonly FailedSet[] = [];

function emit(): void {
  for (const listener of listeners) listener();
}

export function getFailedSets(sessionId: string): readonly FailedSet[] {
  return bySession.get(sessionId) ?? EMPTY;
}

export function recordFailedSet(
  sessionId: string,
  input: LogSetInput,
  message: string,
): void {
  const current = getFailedSets(sessionId);
  const next = current.filter((entry) => entry.input.id !== input.id);
  next.push({ input, message });
  bySession.set(sessionId, next);
  emit();
}

/**
 * Drop one set from the list, by its id. Called on a successful retry and
 * when the user dismisses the row - and unconditionally on any success, since
 * the same id succeeding is precisely what makes the earlier failure moot.
 */
export function clearFailedSet(sessionId: string, setId: string): void {
  const current = getFailedSets(sessionId);
  if (!current.some((entry) => entry.input.id === setId)) return;
  const next = current.filter((entry) => entry.input.id !== setId);
  if (next.length === 0) bySession.delete(sessionId);
  else bySession.set(sessionId, next);
  emit();
}

export function clearFailedSets(sessionId: string): void {
  if (!bySession.delete(sessionId)) return;
  emit();
}

/** Test-only reset. */
export function resetFailedSets(): void {
  bySession.clear();
  emit();
}

export function subscribeToFailedSets(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useFailedSets(sessionId: string): readonly FailedSet[] {
  return useSyncExternalStore(
    subscribeToFailedSets,
    () => getFailedSets(sessionId),
    () => EMPTY,
  );
}
