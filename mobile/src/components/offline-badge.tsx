import { StyleSheet, Text, View } from 'react-native';
import { useIsOnline } from '@/api/use-is-online';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * "Offline — sets will sync", shown only while there is something to say.
 *
 * It is worth the pixels because the app's behaviour genuinely changes: a set
 * logged offline is *paused*, not failed, and the Log button comes back
 * immediately as though it had saved. Without this badge that is
 * indistinguishable from a successful save, and the user has no way to know
 * that closing the app would lose the set.
 *
 * Which is the limitation to be honest about: paused mutations live in memory.
 * They survive the screen, the tab and backgrounding, but not the app being
 * killed. Persisting the queue is the offline-first stretch goal; until then
 * the badge counts what is at risk.
 */
export function OfflineBadge({
  pendingCount = 0,
}: {
  /** Sets waiting to reach the server. Zero on screens that log none. */
  pendingCount?: number;
}): React.ReactElement | null {
  const online = useIsOnline();

  if (online && pendingCount === 0) return null;

  return (
    <View
      style={[styles.badge, online ? styles.syncing : styles.offline]}
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.text}>
        {online
          ? `Syncing ${pendingCount} set${pendingCount === 1 ? '' : 's'}…`
          : pendingCount > 0
            ? `Offline — ${pendingCount} set${
                pendingCount === 1 ? '' : 's'
              } will sync when you are back`
            : 'Offline — sets will sync when you are back'}
      </Text>
      {!online && pendingCount > 0 ? (
        <Text style={styles.hint}>Keep the app open until they do.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 2,
  },
  offline: {
    backgroundColor: 'rgba(253, 176, 34, 0.12)',
    borderColor: colors.warning,
  },
  syncing: {
    backgroundColor: 'rgba(50, 213, 131, 0.10)',
    borderColor: colors.success,
  },
  text: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  hint: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
