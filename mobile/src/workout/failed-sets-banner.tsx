import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LogSetInput } from '@/api/sessions';
import { formatWeight, type WeightUnit } from '@/settings/units';
import { clearFailedSet, type FailedSet } from '@/workout/failed-sets';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The sets that did not make it, with a way to send them again.
 *
 * **Why this is not a toast.** A set that failed is unfinished business: the
 * number is in the user's head and nowhere else, and a notice that
 * auto-dismisses after six seconds is a set lost for good. So this stays on
 * screen until it is retried or explicitly discarded, and it says which lift
 * and which numbers, so the set can be re-entered by hand if all else fails.
 *
 * **Why retrying is safe.** Each row carries the original `LogSetInput`,
 * including the client-generated `id` minted when Log was first tapped. The
 * server answers a replay of that id with 200 and creates nothing, so Retry
 * cannot duplicate a set that actually did land - which is the case this is
 * most likely to be used for, since a dropped *response* looks exactly like a
 * dropped request from here.
 */
export function FailedSetsBanner({
  failed,
  sessionId,
  unit,
  exerciseNameOf,
  onRetry,
}: {
  failed: readonly FailedSet[];
  sessionId: string;
  unit: WeightUnit;
  exerciseNameOf: (exerciseId: string) => string;
  onRetry: (input: LogSetInput) => void;
}): React.ReactElement | null {
  if (failed.length === 0) return null;

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Text style={styles.heading}>
        {failed.length === 1
          ? 'A set did not save'
          : `${failed.length} sets did not save`}
      </Text>

      {failed.map(({ input, message }) => (
        <View key={input.id} style={styles.row}>
          <Text style={styles.detail}>
            {exerciseNameOf(input.exerciseId)} ·{' '}
            {formatWeight(input.weight, unit)} × {input.reps}
            {input.isWarmup ? ' (warm-up)' : ''}
          </Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Retry ${exerciseNameOf(input.exerciseId)} set`}
              onPress={() => onRetry(input)}
              hitSlop={8}
              style={styles.action}
            >
              <Text style={styles.retry}>Retry</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Discard this set"
              onPress={() => clearFailedSet(sessionId, input.id)}
              hitSlop={8}
              style={styles.action}
            >
              <Text style={styles.discard}>Discard</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: 'rgba(255, 77, 79, 0.12)',
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  heading: {
    ...typography.heading,
    color: colors.text,
  },
  row: {
    gap: spacing.xs,
  },
  detail: {
    ...typography.body,
    color: colors.text,
  },
  message: {
    ...typography.caption,
    color: colors.textMuted,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.lg,
  },
  action: {
    minHeight: 44,
    justifyContent: 'center',
  },
  retry: {
    ...typography.body,
    color: colors.accent,
    fontWeight: '600',
  },
  discard: {
    ...typography.body,
    color: colors.textMuted,
  },
});
