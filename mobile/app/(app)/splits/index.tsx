import { Link, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSplits } from '@/api/splits';
import type { SplitSummary } from '@/api/types';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/message';
import { Screen } from '@/components/screen';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The Splits tab's root: every split this user owns, newest first.
 *
 * `GET /splits` returns a `dayCount` instead of the tree, and is deliberately
 * unpaginated because a user is capped at 20 splits, so this is one small
 * request and `FlatList` never has more than 20 rows. Pull-to-refresh is wired
 * to the query's own `refetch`, so the spinner and the request cannot
 * disagree.
 */
export default function SplitsScreen(): React.ReactElement {
  const { data, error, isPending, isRefetching, refetch } = useSplits();

  return (
    <Screen edges={['top', 'left', 'right']} padded={false}>
      <View style={styles.header}>
        <Text style={styles.title}>Splits</Text>
        {data && data.length > 0 ? (
          <Link href="/splits/new" style={styles.headerAction}>
            New
          </Link>
        ) : null}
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
        <FlatList
          data={data ?? []}
          keyExtractor={(split) => split.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => void refetch()}
              tintColor={colors.accent}
            />
          }
          renderItem={({ item }) => <SplitRow split={item} />}
          ListEmptyComponent={<EmptyState />}
        />
      )}
    </Screen>
  );
}

function SplitRow({ split }: { split: SplitSummary }): React.ReactElement {
  const router = useRouter();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${split.name}, ${describeDayCount(split.dayCount)}`}
      onPress={() => router.push(`/splits/${split.id}`)}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{split.name}</Text>
        <Text style={styles.rowMeta}>{describeDayCount(split.dayCount)}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

/**
 * The empty state is the one screen in this tab with a job beyond showing
 * data: a new user has no idea what a "split" is supposed to look like in this
 * app. Two routes out, and the template one is listed first because it is the
 * one that ends with a usable plan.
 */
function EmptyState(): React.ReactElement {
  const router = useRouter();

  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>No splits yet</Text>
      <Text style={styles.emptyBody}>
        A split is your weekly plan: a few named days, each with the exercises
        you do on it. Start from a ready-made one, or build your own.
      </Text>
      <View style={styles.emptyActions}>
        <Button
          label="Start from a template"
          onPress={() => router.push('/splits/templates')}
        />
        <Button
          label="Build from scratch"
          variant="secondary"
          onPress={() => router.push('/splits/new')}
        />
      </View>
    </View>
  );
}

function describeDayCount(count: number): string {
  return count === 1 ? '1 day' : `${count} days`;
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  title: {
    ...typography.title,
    color: colors.text,
  },
  headerAction: {
    ...typography.bodyStrong,
    color: colors.accent,
    paddingVertical: spacing.md,
    paddingLeft: spacing.lg,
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
    gap: spacing.sm,
    flexGrow: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    minHeight: 64,
  },
  rowPressed: {
    opacity: 0.75,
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
  chevron: {
    fontSize: 24,
    color: colors.textFaint,
  },
  empty: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  emptyTitle: {
    ...typography.heading,
    color: colors.text,
  },
  emptyBody: {
    ...typography.body,
    color: colors.textMuted,
  },
  emptyActions: {
    gap: spacing.md,
    paddingTop: spacing.md,
  },
});
