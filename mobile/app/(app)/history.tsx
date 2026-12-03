import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/screen';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The History tab, a placeholder until Task 9d.
 *
 * It exists now rather than later because the tab bar is part of the app's
 * shape: adding a fourth tab after the user has learned a three-tab layout
 * moves every other target under their thumb. The backend's
 * `GET /sessions` already returns the cursor-paginated history this will read.
 */
export default function HistoryScreen(): React.ReactElement {
  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title}>History</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Nothing to show yet</Text>
        <Text style={styles.cardBody}>
          Finished workouts will appear here - date, duration, exercises and
          total volume - once logging sets exists.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  title: {
    ...typography.title,
    color: colors.text,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.heading,
    color: colors.text,
  },
  cardBody: {
    ...typography.body,
    color: colors.textMuted,
  },
});
