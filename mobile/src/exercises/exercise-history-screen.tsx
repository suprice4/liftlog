import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useExerciseHistory } from '@/api/history';
import { useExercise } from '@/api/exercises';
import type { ExerciseHistoryEntry } from '@/api/types';
import { Screen } from '@/components/screen';
import {
  EmptyState,
  ErrorState,
  ListFooter,
  OfflineState,
  SkeletonList,
} from '@/components/states';
import { describeSessionPlan, formatRowDate } from '@/history/sections';
import { formatVolume, formatWeightValue } from '@/settings/units';
import { useSettings } from '@/settings/settings-context';
import { formatGroups, groupByWeight } from '@/workout/last-time';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Every session in which one lift was performed, newest first.
 *
 * This screen is reached from two different tabs - a workout card and a past
 * session's exercise name - so it lives in `src/` as a component and each tab
 * has a three-line route file that renders it. expo-router routes are files,
 * and a file can only be in one stack, so sharing the screen rather than the
 * route is how one screen appears in two stacks while each tab keeps its own
 * back history.
 *
 * It is the groundwork for the Phase 2 progress charts, which is why the
 * backend returns `volumeKg` and `topSet` per session: those are the two
 * series a graph would plot, and they are already on screen as text.
 *
 * Set lines reuse `groupByWeight`/`formatGroups` from the workout screen's
 * "last time" row, so "80 × 8, 8, 7" means the same thing and is spelled the
 * same way in both places.
 */
export function ExerciseHistoryScreen({
  exerciseId,
}: {
  exerciseId: string;
}): React.ReactElement {
  const { unit } = useSettings();
  const exercise = useExercise(exerciseId);
  const history = useExerciseHistory(exerciseId);

  const entries = (history.data?.pages ?? []).flatMap((page) => page.items);

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <View style={styles.header}>
        <Text style={styles.title}>{exercise.data?.name ?? 'Exercise'}</Text>
        {exercise.data?.archivedAt ? (
          <Text style={styles.archived}>
            Deleted from your exercises - its history is kept.
          </Text>
        ) : null}
      </View>

      {history.isPaused ? (
        <View style={styles.padded}>
          <OfflineState
            what="This lift's history"
            testID="exercise-history-offline"
          />
        </View>
      ) : history.isPending ? (
        <View style={styles.padded}>
          <SkeletonList count={4} testID="exercise-history-skeleton" />
        </View>
      ) : history.isError ? (
        <View style={styles.padded}>
          <ErrorState
            error={history.error}
            onRetry={() => void history.refetch()}
            retrying={history.isFetching}
            testID="exercise-history-error"
          />
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(entry) => entry.sessionId}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => <HistoryCard entry={item} unit={unit} />}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (history.hasNextPage && !history.isFetchingNextPage) {
              void history.fetchNextPage();
            }
          }}
          ListEmptyComponent={
            <EmptyState
              title="No history yet"
              body="Once you log a working set of this exercise in a finished workout, it shows up here."
              testID="exercise-history-empty"
            />
          }
          ListFooterComponent={
            entries.length === 0 ? undefined : (
              <ListFooter
                loading={history.isFetchingNextPage}
                reachedEnd={!history.hasNextPage}
                endLabel={`${entries.length} session${entries.length === 1 ? '' : 's'} with this lift.`}
              />
            )
          }
        />
      )}
    </Screen>
  );
}

function HistoryCard({
  entry,
  unit,
}: {
  entry: ExerciseHistoryEntry;
  unit: ReturnType<typeof useSettings>['unit'];
}): React.ReactElement {
  const working = entry.sets.filter((set) => !set.isWarmup);
  const warmups = entry.sets.filter((set) => set.isWarmup);

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.date}>{formatRowDate(entry.startedAt)}</Text>
        <Text style={styles.top}>
          Top {formatWeightValue(entry.topSet.weight, unit)} ×{' '}
          {entry.topSet.reps}
        </Text>
      </View>

      <Text style={styles.sets}>
        {formatGroups(groupByWeight(working), unit)}
      </Text>

      {warmups.length > 0 ? (
        <Text style={styles.warmups}>
          {warmups.length} warm-up{warmups.length === 1 ? '' : 's'}:{' '}
          {formatGroups(groupByWeight(warmups), unit)}
        </Text>
      ) : null}

      <Text style={styles.meta}>
        {describeSessionPlan(entry)} · {entry.workingSetCount} set
        {entry.workingSetCount === 1 ? '' : 's'} ·{' '}
        {formatVolume(entry.volumeKg, unit)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.xs,
  },
  title: {
    ...typography.title,
    color: colors.text,
  },
  archived: {
    ...typography.caption,
    color: colors.warning,
  },
  padded: {
    paddingHorizontal: spacing.lg,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  separator: {
    height: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  date: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  top: {
    ...typography.caption,
    color: colors.accent,
  },
  sets: {
    ...typography.body,
    color: colors.text,
  },
  /** Dimmed, like the warm-ups on the workout card. */
  warmups: {
    ...typography.caption,
    color: colors.textFaint,
  },
  meta: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
