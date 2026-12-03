import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/**
 * Whether TanStack Query currently believes the device is online.
 *
 * Reading `onlineManager` rather than NetInfo directly is deliberate: the badge
 * must say the same thing the mutation queue is acting on. If the UI read
 * NetInfo and the queue read `onlineManager`, a disagreement between them would
 * show as "Offline" next to a set that just saved, or worse the reverse.
 *
 * `onlineManager.subscribe` returns its own unsubscribe function and
 * `isOnline()` is a cheap boolean read, so it fits `useSyncExternalStore`
 * exactly - this is the shape that API was designed for.
 */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => onlineManager.subscribe(onStoreChange),
    () => onlineManager.isOnline(),
    () => true,
  );
}
