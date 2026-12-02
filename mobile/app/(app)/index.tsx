import { useMemo } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { EQUIPMENT_LABELS, groupByMuscle, useExercises } from '@/api/exercises';
import type { Exercise } from '@/api/types';
import { useAuth } from '@/auth/auth-context';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/message';
import { Screen } from '@/components/screen';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Placeholder home screen for Task 9a. Its job is to prove the whole chain
 * works on a real phone: token out of the Keychain, bearer header attached,
 * authenticated GET, typed response rendered. Task 9b replaces it with the
 * split list.
 *
 * `SectionList` is React Native's grouped list. It only renders the rows near
 * the viewport, which matters more here than it looks: the exercise library is
 * 35 rows now and the same screen will hold a user's 200 custom ones later.
 */
export default function HomeScreen(): React.ReactElement {
  const { user } = useAuth();
  const { data, error, isPending, isRefetching, refetch } = useExercises();

  const sections = useMemo(
    () =>
      groupByMuscle(data ?? []).map((group) => ({
        title: group.label,
        data: group.exercises,
      })),
    [data],
  );

  const greeting = user?.name?.trim() ? `Hi ${user.name.trim()}` : 'Hi there';

  return (
    <Screen edges={['top', 'left', 'right']} padded={false}>
      <View style={styles.header}>
        <Text style={styles.greeting}>{greeting}</Text>
        <Text style={styles.subtitle}>
          {isPending
            ? 'Loading your exercise library…'
            : `${data?.length ?? 0} exercises available`}
        </Text>
      </View>

      {isPending ? (
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : error ? (
        <View style={styles.errorBlock}>
          <ErrorMessage error={error} />
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => void refetch()}
          />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(exercise) => exercise.id}
          contentContainerStyle={styles.listContent}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => void refetch()}
              tintColor={colors.accent}
            />
          }
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionHeader}>
              {section.title.toUpperCase()}
            </Text>
          )}
          renderItem={({ item }) => <ExerciseRow exercise={item} />}
          ListEmptyComponent={
            <Text style={styles.empty}>
              No exercises yet. The default library should have 35 - if this is
              empty, the seed did not run.
            </Text>
          }
        />
      )}
    </Screen>
  );
}

function ExerciseRow({ exercise }: { exercise: Exercise }): React.ReactElement {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{exercise.name}</Text>
        <Text style={styles.rowMeta}>
          {EQUIPMENT_LABELS[exercise.equipment]}
        </Text>
      </View>
      {exercise.isCustom ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Custom</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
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
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBlock: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.xs,
  },
  sectionHeader: {
    ...typography.overline,
    color: colors.textFaint,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    // Comfortably over the 44pt minimum: these become tappable in Task 9b.
    minHeight: 56,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  rowMeta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  badge: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  empty: {
    ...typography.body,
    color: colors.textMuted,
    paddingTop: spacing.xl,
  },
});
