import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSplits } from '@/api/splits';
import { useAuth } from '@/auth/auth-context';
import { Screen } from '@/components/screen';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The Workout tab: still a placeholder, now a smaller one.
 *
 * Task 9a used this screen to prove the whole chain worked end to end by
 * listing the exercise library. That job is done, and the library now has a
 * real home inside the exercise picker, so listing it twice would just be two
 * places to keep in step. Task 9c replaces this with "start from a split day,
 * log sets, see what you did last time".
 *
 * It reads the split list anyway, because the one useful thing it can say
 * today is whether there is anything to start a workout *from* - and because
 * the query is shared with the Splits tab, so this costs no extra request.
 */
export default function WorkoutScreen(): React.ReactElement {
  const { user } = useAuth();
  const { data: splits } = useSplits();

  const greeting = user?.name?.trim() ? `Hi ${user.name.trim()}` : 'Hi there';
  const splitCount = splits?.length ?? 0;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.greeting}>{greeting}</Text>
        <Text style={styles.subtitle}>Ready to lift?</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Starting a workout comes next</Text>
        <Text style={styles.cardBody}>
          The active workout screen - pick a day, log sets, see what you lifted
          last time - is the next task. For now, build the plan it will run
          from.
        </Text>
        <Link href="/splits" style={styles.link}>
          {splitCount > 0
            ? `Open your splits (${splitCount})`
            : 'Create your first split'}
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.xs,
  },
  greeting: {
    ...typography.title,
    color: colors.text,
  },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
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
  link: {
    ...typography.bodyStrong,
    color: colors.accent,
    paddingTop: spacing.sm,
    // A link is a tap target like any other.
    minHeight: 44,
  },
});
