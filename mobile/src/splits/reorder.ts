/**
 * The ↑/↓ buttons, as one pure function.
 *
 * Both reorder endpoints take the *full ordered id list* and require an exact
 * permutation of what the server currently holds - a missing, extra or
 * duplicate id is a 400. So the client's job is never "move item 3 up"; it is
 * "here is the whole new order". That is a deliberate backend choice: the
 * permutation check doubles as the authorization step, since the updates then
 * run on `where: { id }` alone.
 *
 * Keeping it pure (ids in, ids out - no cache, no request) is what makes the
 * edge cases cheap to test: moving the first item up and the last item down
 * must be no-ops, not off-by-one crashes or silent wrap-arounds.
 */

export type MoveDirection = 'up' | 'down';

/**
 * The list with the item at `index` swapped with its neighbour, or the same
 * array reference when the move would fall off either end.
 *
 * Returning the identical reference for a no-op is useful rather than lazy:
 * the caller can skip the request with `next === ids`, so a tap on a disabled
 * edge button cannot send a pointless PUT.
 */
export function moveItem<T>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): readonly T[] {
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= items.length) return items;
  if (target < 0 || target >= items.length) return items;

  const next = [...items];
  const a = next[index] as T;
  const b = next[target] as T;
  next[index] = b;
  next[target] = a;
  return next;
}

/** True when the ↑ / ↓ button at this position should be disabled. */
export function canMove(
  length: number,
  index: number,
  direction: MoveDirection,
): boolean {
  return direction === 'up' ? index > 0 : index < length - 1;
}

/**
 * The body for a reorder request: the ids of `items` after the move.
 *
 * Takes an id accessor so it serves both lists - days are keyed by day id,
 * exercises by *entry* id (the id of that exercise on that day, not the
 * exercise's own id). Mixing those two up is the easiest mistake to make here
 * and produces a 400 that reads like a stale-list error, so the call sites
 * pass the accessor explicitly.
 */
export function orderedIdsAfterMove<T>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
  idOf: (item: T) => string,
): string[] | null {
  const moved = moveItem(items, index, direction);
  if (moved === items) return null;
  return moved.map(idOf);
}
