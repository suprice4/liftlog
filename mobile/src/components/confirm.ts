import { Alert } from 'react-native';

/**
 * A destructive confirmation, as a promise.
 *
 * `Alert.alert` is the native iOS dialog and is callback-based; wrapping it in
 * a promise lets the caller stay linear:
 *
 *     if (!(await confirmDestructive({ ... }))) return;
 *     deleteSplit();
 *
 * `cancelable: false` is not set, because dismissing by tapping outside should
 * mean "no" - and `onDismiss` resolves false for exactly that reason.
 *
 * Reserved for deletes. Everything else in this app reports through the
 * non-blocking notice bar; a modal that must be tapped away is a cost worth
 * paying only when the action cannot be undone.
 */
export function confirmDestructive({
  title,
  message,
  confirmLabel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        {
          text: confirmLabel,
          style: 'destructive',
          onPress: () => resolve(true),
        },
      ],
      { onDismiss: () => resolve(false) },
    );
  });
}

/**
 * The sentence every delete confirmation in this app ends with.
 *
 * It is true because of a backend design decision, not a promise: a session
 * snapshots `splitName` and `splitDayName` when it starts, and
 * `WorkoutSession.splitDayId` is `SetNull`, so deleting the plan cannot reach
 * the history. Worth saying out loud, because "delete my split" sounds like it
 * should take the workouts with it.
 */
export const HISTORY_IS_SAFE = 'Your past workouts keep their history.';
