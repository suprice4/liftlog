import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SessionSummary } from '@/api/types';
import { formatVolume, type WeightUnit } from '@/settings/units';
import { formatDuration } from '@/workout/rest-timer';
import { colors, MIN_TOUCH_SIZE, radius, spacing, typography } from '@/theme';
import { describeSessionPlan, formatRowDate } from './sections';

/**
 * One workout in the history list.
 *
 * An **unfinished** session is marked "In progress" and is not shown with a
 * duration or a volume, because neither is final. Tapping it goes to the
 * active workout screen rather than to the read-only detail: if a session is
 * still running, what the user wants is to carry on logging, not to look at
 * it. The screen above owns that decision; this component only reports which
 * kind of row was tapped by way of `session.endedAt`.
 *
 * The numbers read as a sentence - "3 exercises · 11 sets · 4,120 kg" - rather
 * than as a labelled table, because at a glance the magnitudes are what
 * matter, and labels would double the row height on an iPhone X.
 */
export function SessionRow({
  session,
  unit,
  onPress,
}: {
  session: SessionSummary;
  unit: WeightUnit;
  onPress: () => void;
}): React.ReactElement {
  const inProgress = session.endedAt === null;
  const plan = describeSessionPlan(session);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${formatRowDate(session.startedAt)}, ${plan}${
        inProgress ? ', in progress' : ''
      }`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.headerLine}>
        <Text style={styles.date}>{formatRowDate(session.startedAt)}</Text>
        {inProgress ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>In progress</Text>
          </View>
        ) : (
          <Text style={styles.duration}>
            {formatDuration(session.durationSeconds)}
          </Text>
        )}
      </View>

      {/* Two lines, not one: at the largest Dynamic Type sizes "Push · PPL"
          does not fit on one, and truncating the thing the user is scanning
          for is worse than a taller row. */}
      <Text style={styles.plan} numberOfLines={2}>
        {plan}
      </Text>

      <Text style={styles.stats}>
        {session.exerciseCount} exercise{session.exerciseCount === 1 ? '' : 's'}
        {' · '}
        {session.workingSetCount} set{session.workingSetCount === 1 ? '' : 's'}
        {inProgress ? '' : ` · ${formatVolume(session.totalVolumeKg, unit)}`}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
    // No fixed height: Dynamic Type has to be able to grow this row.
    minHeight: MIN_TOUCH_SIZE,
  },
  pressed: {
    borderColor: colors.borderStrong,
  },
  headerLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  date: {
    ...typography.bodyStrong,
    color: colors.text,
    flexShrink: 1,
  },
  duration: {
    ...typography.caption,
    color: colors.textMuted,
  },
  badge: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.onAccent,
  },
  plan: {
    ...typography.body,
    color: colors.textMuted,
  },
  stats: {
    ...typography.caption,
    color: colors.textFaint,
  },
});
