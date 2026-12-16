import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CoachAdvice } from '@/coach/coach';
import { describeProgression, PROGRESSION_HINTS } from '@/coach/progression';
import { describeWarmup, type WarmupSuggestion } from '@/coach/warmups';
import { formatRepRange } from '@/settings/rep-range';
import { MIN_TOUCH_SIZE, colors, radius, spacing, typography } from '@/theme';
import type { WeightUnit } from '@/settings/units';

/**
 * What the coach has to say about one exercise, rendered above the input row.
 *
 * Two parts, deliberately in this order: the **warm-ups** come first because
 * they happen first, and the **suggestion** sits directly above the row it is
 * advice about, so the number being recommended is next to the field you type
 * it into.
 *
 * Nothing here logs anything by itself. A warm-up row is a pre-filled
 * suggestion with a button on it, and `onLogWarmup` is only ever called from
 * a tap - auto-logging sets the user did not perform would corrupt the one
 * thing this app is for.
 *
 * The panel renders nothing at all when there is nothing to say, which is the
 * common case for a lift with no history. An empty bordered box that says
 * "no advice" is worse than silence.
 */
export function CoachPanel({
  coach,
  unit,
  busy,
  onLogWarmup,
  onDismissWarmup,
}: {
  coach: CoachAdvice;
  unit: WeightUnit;
  busy: boolean;
  onLogWarmup: (warmup: WarmupSuggestion) => void;
  onDismissWarmup: (key: string) => void;
}): React.ReactElement | null {
  const hasWarmups = coach.warmups.length > 0;
  const hasNext = coach.next !== null;

  if (!hasWarmups && !hasNext) return null;

  return (
    <View style={styles.panel}>
      {hasWarmups ? (
        <View style={styles.warmups}>
          <Text style={styles.sectionLabel}>Warm-up</Text>
          {coach.warmups.map((warmup) => (
            <View key={warmup.key} style={styles.warmupRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Log warm-up, ${describeWarmup(
                  warmup,
                  unit,
                )}, ${Math.round(warmup.percent * 100)} percent`}
                disabled={busy}
                onPress={() => onLogWarmup(warmup)}
                style={({ pressed }) => [
                  styles.warmupMain,
                  pressed && !busy && styles.pressed,
                  busy && styles.inert,
                ]}
              >
                <Text style={styles.warmupText}>
                  {describeWarmup(warmup, unit)}
                </Text>
                <Text style={styles.warmupPercent}>
                  {Math.round(warmup.percent * 100)}%
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Dismiss warm-up, ${describeWarmup(
                  warmup,
                  unit,
                )}`}
                disabled={busy}
                onPress={() => onDismissWarmup(warmup.key)}
                hitSlop={spacing.sm}
                style={({ pressed }) => [
                  styles.dismiss,
                  pressed && !busy && styles.pressed,
                ]}
              >
                <Text style={styles.dismissText}>×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {coach.next ? (
        <View style={styles.suggestion}>
          <Text style={styles.suggestionText}>
            {describeProgression(coach.next, unit)}
          </Text>
          <Text style={styles.hint}>
            {PROGRESSION_HINTS[coach.next.kind]}
            {/*
              Where the range came from, because "aim 10" is only meaningful
              if you know it is 8-12 and whether you chose that here or in the
              split. Without it a suggestion from the fallback setting looks
              like the app inventing a target.
            */}
            {coach.rangeSource === 'plan'
              ? ` Plan: ${formatRepRange(coach.range)}.`
              : ` Default: ${formatRepRange(coach.range)}.`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.sm,
  },
  sectionLabel: {
    ...typography.caption,
    color: colors.textFaint,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  warmups: {
    gap: spacing.xs,
  },
  warmupRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.xs,
  },
  warmupMain: {
    flex: 1,
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  warmupText: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  warmupPercent: {
    ...typography.caption,
    color: colors.textFaint,
  },
  dismiss: {
    minHeight: MIN_TOUCH_SIZE,
    minWidth: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  dismissText: {
    ...typography.bodyStrong,
    color: colors.textFaint,
  },
  pressed: {
    opacity: 0.6,
  },
  inert: {
    opacity: 0.5,
  },
  suggestion: {
    gap: 2,
  },
  suggestionText: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  hint: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
