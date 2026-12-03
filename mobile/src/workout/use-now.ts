import { useCallback, useSyncExternalStore } from 'react';

/**
 * A clock that re-renders, built as an external store.
 *
 * Anything on this screen that shows elapsed or remaining time is derived from
 * `Date.now()` rather than counted down in state, so that it survives the app
 * being backgrounded - iOS throttles and then suspends timers, so a counter
 * that subtracts one per tick is simply wrong after 90 seconds in a pocket. A
 * derived value still needs something to trigger the re-render, which is all
 * this hook provides; a missed tick costs nothing, because the next render
 * recomputes from the wall clock.
 *
 * **Why `useSyncExternalStore` rather than `useState` + `setInterval`.** The
 * wall clock is exactly what this hook is for: a value that changes outside
 * React and that React has to subscribe to. Writing it as state means either
 * a `setState` inside the effect body - which React 19's lint rules reject,
 * and rightly, since it schedules a second render pass on every mount - or
 * accepting that `now` is stale for one whole interval after the timer starts,
 * which for a 90-second rest timer shows the wrong number on the first frame.
 * `useSyncExternalStore` reads the current value during render instead.
 *
 * **The snapshot has to be stable**, or React loops: it compares snapshots to
 * decide whether to re-render, and a raw `Date.now()` is different every call.
 * So the snapshot is *quantised* to the tick interval - it changes once per
 * tick and is byte-identical in between. Sub-interval precision is of no use
 * to a human-readable countdown anyway.
 *
 * Pass `null` to stop ticking: an idle rest timer should not wake the JS
 * thread twice a second.
 */
export function useNow(intervalMs: number | null): number {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (intervalMs === null) return () => {};
      const id = setInterval(onStoreChange, intervalMs);
      return () => clearInterval(id);
    },
    [intervalMs],
  );

  const getSnapshot = useCallback(() => {
    const quantum = intervalMs ?? 1000;
    return Math.floor(Date.now() / quantum) * quantum;
  }, [intervalMs]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
