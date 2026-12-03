import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  activeSessionIdFromError,
  useActiveSession,
  useDeleteSession,
  useRecentSessions,
  useStartSession,
} from '@/api/sessions';
import { useSplit, useSplits } from '@/api/splits';
import type { SessionDetail } from '@/api/types';
import { useAuth } from '@/auth/auth-context';
import { Button } from '@/components/button';
import { confirmDestructive } from '@/components/confirm';
import { ErrorMessage } from '@/components/message';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { useSettings } from '@/settings/settings-context';
import { formatVolume } from '@/settings/units';
import { suggestNextDayId } from '@/workout/next-day';
import { formatElapsed } from '@/workout/rest-timer';
import { useNow } from '@/workout/use-now';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The Workout tab: resume what is running, or start something.
 *
 * `GET /sessions/active` is re-asked on every focus, not just on mount. This
 * is the one query in the app where a stale answer is actively harmful - if
 * the app has been open for an hour and a session was started or finished on
 * another device, offering "Start workout" here would hit the one-active-
 * session 409, and offering "Resume" for a finished session would be worse.
 */
export default function WorkoutHomeScreen(): React.ReactElement {
  const active = useActiveSession();
  // Destructured so the effect below depends on the function, not on the
  // whole query result - which gets a new identity on every data change and
  // would re-run the effect in a loop.
  const { refetch } = active;

  // `useFocusEffect` is expo-router's "this screen became visible" hook - the
  // navigation equivalent of a window focus event. Tab switches do not
  // remount, so without it the query would only run once per app launch.
  // The callback is memoised because useFocusEffect re-subscribes whenever it
  // changes identity.
  useFocusEffect(
    useCallback(() => {
      void refetch();
      // No cleanup: a refetch is fire-and-forget, and TanStack Query cancels
      // or ignores it if the screen is gone.
    }, [refetch]),
  );

  if (active.isPending) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </Screen>
    );
  }

  const session = active.data?.session ?? null;

  return (
    <Screen edges={['top', 'left', 'right']} padded={false}>
      <ScrollView contentContainerStyle={styles.content}>
        <Greeting />

        {active.error ? (
          <View style={styles.errorBlock}>
            <ErrorMessage error={active.error} />
            <Button
              label="Try again"
              variant="secondary"
              onPress={() => void active.refetch()}
            />
          </View>
        ) : session ? (
          <ResumeCard session={session} />
        ) : (
          <StartPicker />
        )}
      </ScrollView>
    </Screen>
  );
}

function Greeting(): React.ReactElement {
  const { user } = useAuth();
  const greeting = user?.name?.trim() ? `Hi ${user.name.trim()}` : 'Hi there';
  return (
    <View style={styles.header}>
      <Text style={styles.greeting}>{greeting}</Text>
      <Text style={styles.subtitle}>Ready to lift?</Text>
    </View>
  );
}

/**
 * The resume card, which is also the crash-recovery path: the app being killed
 * mid-workout is indistinguishable from the app being closed on purpose, and
 * either way the session is still open on the server. Nothing is stored
 * locally for this to work.
 */
function ResumeCard({
  session,
}: {
  session: SessionDetail;
}): React.ReactElement {
  const router = useRouter();
  const { unit } = useSettings();
  const now = useNow(1000);

  return (
    <View style={styles.resumeCard}>
      <Text style={styles.resumeLabel}>In progress</Text>
      <Text style={styles.resumeTitle}>
        {session.splitDayName ?? 'Freestyle workout'}
      </Text>
      {session.splitName ? (
        <Text style={styles.resumeMeta}>{session.splitName}</Text>
      ) : null}

      <View style={styles.resumeStats}>
        <Text style={styles.resumeStat}>
          {formatElapsed(session.startedAt, now)}
        </Text>
        <Text style={styles.resumeStatLabel}>
          {session.workingSetCount}{' '}
          {session.workingSetCount === 1 ? 'set' : 'sets'} ·{' '}
          {formatVolume(session.totalVolumeKg, unit)}
        </Text>
      </View>

      <Button
        label="Resume workout"
        onPress={() => router.push(`/session/${session.id}`)}
      />
    </View>
  );
}

/**
 * Choose a split, then a day - with the next day in the rotation preselected.
 *
 * Two taps from cold to lifting, three if the suggestion is wrong. The
 * suggestion itself is `suggestNextDayId`, a pure function tested on its own;
 * everything here is the plumbing that feeds it the split's days and the
 * recent sessions.
 */
function StartPicker(): React.ReactElement {
  const router = useRouter();
  const splits = useSplits();
  const recent = useRecentSessions();
  const startSession = useStartSession();
  const deleteSession = useDeleteSession();
  const { notice, showError, dismiss } = useNotice();

  const [splitId, setSplitId] = useState<string | null>(null);
  const split = useSplit(splitId ?? undefined);

  const suggestedDayId =
    split.data && recent.data
      ? suggestNextDayId(split.data.name, split.data.days, recent.data)
      : null;

  /**
   * A 409 means another session is already running - started on another
   * device, or in a copy of this app that never finished it. The error's
   * `details.activeSessionId` is what makes the recovery possible, which is
   * the entire reason the backend has an opt-in `details` channel.
   */
  const handleStartError = (error: unknown, retry: () => void): void => {
    const activeId = activeSessionIdFromError(error);
    if (!activeId) {
      showError(error);
      return;
    }

    void (async () => {
      const discard = await confirmDestructive({
        title: 'A workout is already running',
        message:
          'Resume it, or discard it and start fresh. Discarding deletes that session and every set in it.',
        confirmLabel: 'Discard and start new',
      });
      if (!discard) {
        router.push(`/session/${activeId}`);
        return;
      }
      deleteSession.mutate(
        { sessionId: activeId },
        { onSuccess: retry, onError: showError },
      );
    })();
  };

  const start = (splitDayId?: string): void => {
    const body = splitDayId === undefined ? {} : { splitDayId };
    startSession.mutate(body, {
      onSuccess: (session) => router.push(`/session/${session.id}`),
      onError: (error) => handleStartError(error, () => start(splitDayId)),
    });
  };

  const busy = startSession.isPending || deleteSession.isPending;

  return (
    <View style={styles.startBlock}>
      <NoticeBar notice={notice} onDismiss={dismiss} />

      {splits.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : splits.data && splits.data.length > 0 ? (
        <>
          <Text style={styles.sectionLabel}>Start from a split</Text>
          <View style={styles.optionList}>
            {splits.data.map((summary) => (
              <Button
                key={summary.id}
                label={`${summary.name} · ${summary.dayCount} ${
                  summary.dayCount === 1 ? 'day' : 'days'
                }`}
                variant={summary.id === splitId ? 'primary' : 'secondary'}
                onPress={() =>
                  setSplitId((current) =>
                    current === summary.id ? null : summary.id,
                  )
                }
              />
            ))}
          </View>
        </>
      ) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No splits yet</Text>
          <Text style={styles.emptyBody}>
            Build a split on the Splits tab and its days show up here - or just
            start freestyle and log whatever you do.
          </Text>
        </View>
      )}

      {splitId && split.data ? (
        <View style={styles.dayBlock}>
          <Text style={styles.sectionLabel}>
            {split.data.days.length === 0
              ? 'No days in this split'
              : 'Which day?'}
          </Text>
          {split.data.days.map((day) => {
            const suggested = day.id === suggestedDayId;
            return (
              <Pressable
                key={day.id}
                accessibilityRole="button"
                accessibilityLabel={`Start ${day.name}${
                  suggested ? ', suggested next' : ''
                }`}
                disabled={busy}
                onPress={() => start(day.id)}
                style={({ pressed }) => [
                  styles.dayRow,
                  suggested && styles.dayRowSuggested,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.dayText}>
                  <Text style={styles.dayName}>{day.name}</Text>
                  <Text style={styles.dayMeta}>
                    {day.exercises.length === 1
                      ? '1 exercise'
                      : `${day.exercises.length} exercises`}
                  </Text>
                </View>
                {suggested ? (
                  <View style={styles.suggestedBadge}>
                    <Text style={styles.suggestedText}>Next up</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.freestyleBlock}>
        <Button
          label="Freestyle workout"
          variant="secondary"
          onPress={() => start()}
          loading={busy}
        />
        <Text style={styles.freestyleNote}>
          No plan - add exercises as you go.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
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
  errorBlock: {
    gap: spacing.lg,
  },
  resumeCard: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  resumeLabel: {
    ...typography.overline,
    color: colors.accent,
  },
  resumeTitle: {
    ...typography.title,
    color: colors.text,
  },
  resumeMeta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  resumeStats: {
    paddingVertical: spacing.md,
    gap: 2,
  },
  resumeStat: {
    ...typography.title,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  resumeStatLabel: {
    ...typography.caption,
    color: colors.textMuted,
  },
  startBlock: {
    gap: spacing.md,
  },
  sectionLabel: {
    ...typography.overline,
    color: colors.textFaint,
  },
  optionList: {
    gap: spacing.sm,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.heading,
    color: colors.text,
  },
  emptyBody: {
    ...typography.body,
    color: colors.textMuted,
  },
  dayBlock: {
    gap: spacing.sm,
  },
  dayRow: {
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
  dayRowSuggested: {
    borderColor: colors.accent,
  },
  dayText: {
    flex: 1,
    gap: 2,
  },
  dayName: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  dayMeta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  suggestedBadge: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  suggestedText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.onAccent,
  },
  freestyleBlock: {
    paddingTop: spacing.md,
    gap: spacing.xs,
  },
  freestyleNote: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
