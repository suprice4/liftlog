import { Modal, StyleSheet, Text, View } from 'react-native';
import type { SessionDetail } from '@/api/types';
import { Button } from '@/components/button';
import { formatVolume, type WeightUnit } from '@/settings/units';
import { colors, radius, spacing, typography } from '@/theme';
import { formatElapsed } from './rest-timer';
import { useNow } from './use-now';

/**
 * The finish confirmation: what the session came to, then Finish or Cancel.
 *
 * The numbers are the server's own - `workingSetCount`, `totalVolumeKg` and
 * `exerciseCount` come down with every set write, so there is nothing to
 * recompute here and no chance of the app's arithmetic disagreeing with the
 * history screen's. Only the duration is local, because the session has not
 * ended yet: `durationSeconds` is null until it does.
 *
 * `Modal` is React Native's own overlay, not a router modal. The sheet is a
 * confirmation *for this screen*, not a destination - it should not get a URL,
 * a back-stack entry, or survive a navigation - and keeping it local means the
 * session id never has to travel through route params.
 *
 * Total volume converts to the display unit. It is kg·reps summed on the
 * server, so for a pounds user it is multiplied once at the end rather than
 * per set, which is both cheaper and avoids compounding rounding.
 */
export function FinishSheet({
  session,
  unit,
  visible,
  busy,
  onCancel,
  onConfirm,
}: {
  session: SessionDetail;
  unit: WeightUnit;
  visible: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): React.ReactElement {
  // Ticking once a second only while the sheet is open.
  const now = useNow(visible ? 1000 : null);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Finish this workout?</Text>
          <Text style={styles.subtitle}>
            {session.splitDayName ?? 'Freestyle session'}
            {session.splitName ? ` · ${session.splitName}` : ''}
          </Text>

          <View style={styles.stats}>
            <Stat
              label="Duration"
              value={formatElapsed(session.startedAt, now)}
            />
            <Stat
              label="Working sets"
              value={String(session.workingSetCount)}
            />
            <Stat label="Exercises" value={String(session.exerciseCount)} />
            <Stat
              label="Volume"
              value={formatVolume(session.totalVolumeKg, unit)}
            />
          </View>

          {session.workingSetCount === 0 ? (
            <Text style={styles.warning}>
              No working sets logged yet. Finishing needs at least one set -
              discard the session instead if you are not training.
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Button label="Keep going" variant="ghost" onPress={onCancel} />
            <Button
              label="Finish workout"
              onPress={onConfirm}
              loading={busy}
              disabled={session.workingSetCount === 0}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.ReactElement {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    // Clear of the iPhone X home indicator without needing a safe-area view
    // inside a transparent modal, where the insets are unreliable.
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  title: {
    ...typography.title,
    color: colors.text,
  },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
  },
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  stat: {
    minWidth: 96,
    gap: 2,
  },
  statValue: {
    ...typography.heading,
    color: colors.accent,
  },
  statLabel: {
    ...typography.caption,
    color: colors.textFaint,
  },
  warning: {
    ...typography.caption,
    color: colors.warning,
  },
  actions: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
});
