import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import {
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { flattenSessionPages, useSessionHistory } from '@/api/history';
import { Screen } from '@/components/screen';
import {
  EmptyState,
  ErrorState,
  ListFooter,
  OfflineState,
  SkeletonList,
} from '@/components/states';
import { groupSessionsByMonth } from '@/history/sections';
import { SessionRow } from '@/history/session-row';
import { useSettings } from '@/settings/settings-context';
import { colors, spacing, typography } from '@/theme';

/**
 * The History tab: every finished workout, newest first, in month sections.
 *
 * **Why `SectionList` and not `FlatList`.** Both virtualise; `SectionList`
 * also gives sticky section headers for free, which is what makes a long
 * scroll legible - the month you are looking at stays pinned at the top.
 *
 * **How "load more" works.** `onEndReached` fires when the scroll gets within
 * `onEndReachedThreshold` screens of the bottom, and it can fire more than
 * once, so the guard on `hasNextPage && !isFetchingNextPage` is required
 * rather than defensive: without it, a fast flick fires three page requests
 * with the same cursor. TanStack Query holds the pages and the cursor (see
 * `src/api/history.ts`), so this screen never sees one.
 */
export default function HistoryScreen(): React.ReactElement {
  const router = useRouter();
  const { unit } = useSettings();
  const history = useSessionHistory();

  const sessions = flattenSessionPages(history.data);
  // Grouping is O(n) but allocates a section array per render; memoising it
  // keeps SectionList from re-rendering every row on an unrelated state
  // change, since it compares `sections` by identity.
  const sections = useMemo(() => groupSessionsByMonth(sessions), [sessions]);

  const open = (session: { id: string; endedAt: string | null }): void => {
    // A running session belongs to the workout screen, where sets can still
    // be logged. The read-only detail is for finished ones.
    // The object form, not a template string: for a dynamic route the typed
    // `href` is the *pattern* plus params, which is what lets the compiler
    // check that `sessionId` is the parameter this route actually declares.
    if (session.endedAt === null) {
      router.push({
        pathname: '/session/[sessionId]',
        params: { sessionId: session.id },
      });
    } else {
      router.push({
        pathname: '/history/[sessionId]',
        params: { sessionId: session.id },
      });
    }
  };

  return (
    <Screen edges={['top', 'left', 'right']} padded={false}>
      <View style={styles.header}>
        <Text style={styles.title}>History</Text>
      </View>

      {history.isPaused ? (
        <View style={styles.padded}>
          <OfflineState what="Your workout history" testID="history-offline" />
        </View>
      ) : history.isPending ? (
        <View style={styles.padded}>
          <SkeletonList count={5} testID="history-skeleton" />
        </View>
      ) : history.isError ? (
        <View style={styles.padded}>
          <ErrorState
            error={history.error}
            onRetry={() => void history.refetch()}
            retrying={history.isFetching}
            testID="history-error"
          />
        </View>
      ) : (
        <SectionList
          testID="history-list"
          sections={sections}
          keyExtractor={(session) => session.id}
          contentContainerStyle={styles.list}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              <Text style={styles.sectionSubtitle}>{section.subtitle}</Text>
            </View>
          )}
          renderItem={({ item }) => (
            <SessionRow session={item} unit={unit} onPress={() => open(item)} />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          // Sticky headers need the section header to have an opaque
          // background, or rows scroll visibly behind the text.
          stickySectionHeadersEnabled
          refreshControl={
            <RefreshControl
              refreshing={history.isRefetching && !history.isFetchingNextPage}
              onRefresh={() => void history.refetch()}
              tintColor={colors.textMuted}
            />
          }
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (history.hasNextPage && !history.isFetchingNextPage) {
              void history.fetchNextPage();
            }
          }}
          ListEmptyComponent={
            <EmptyState
              title="No workouts yet"
              body="Finished workouts show up here with their duration, sets and total volume."
              actionLabel="Start a workout"
              onAction={() => router.push('/')}
              testID="history-empty"
            />
          }
          ListFooterComponent={
            sessions.length === 0 ? undefined : (
              <ListFooter
                loading={history.isFetchingNextPage}
                reachedEnd={!history.hasNextPage}
                endLabel={`That is all ${sessions.length} workouts.`}
              />
            )
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  title: {
    ...typography.title,
    color: colors.text,
  },
  padded: {
    paddingHorizontal: spacing.lg,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.bg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.overline,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  sectionSubtitle: {
    ...typography.caption,
    color: colors.textFaint,
  },
  separator: {
    height: spacing.md,
  },
});
