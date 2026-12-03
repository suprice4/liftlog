import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ApiError, describeApiError } from '@/api/errors';
import { Button } from '@/components/button';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The three states every screen that loads something has to show, extracted
 * once so they look the same everywhere: loading, empty and error.
 *
 * **Why skeletons instead of a spinner on a list.** A centred spinner tells
 * the user "something is happening somewhere". A skeleton tells them what is
 * about to arrive and roughly how much of it, and because it occupies the same
 * space as the real rows, the content does not jump when it lands. A spinner
 * is still right for a *single* short action - a button, the footer of a list
 * that is already on screen - because there is no shape to promise there.
 *
 * **Why the empty state carries an action.** "No workouts yet" is a dead end;
 * "No workouts yet - start one" is the next step. An empty state is the first
 * thing a new user sees, so it is onboarding, not an error.
 *
 * Everything here scales with Dynamic Type: no `height` on anything that
 * contains text, so a larger system font grows the row rather than clipping
 * it. The skeleton blocks are the exception - they have no text, and their
 * heights are deliberately close to the real rows'.
 */

/** One grey block. `lines` makes a stack of them, narrowing like real text. */
export function Skeleton({
  width = '100%',
  height = 14,
}: {
  width?: number | `${number}%`;
  height?: number;
}): React.ReactElement {
  return (
    <View
      style={[styles.skeleton, { width, height }]}
      // A skeleton is decorative: announcing "blank" three times is worse
      // than saying nothing, and the live region on the screen's own
      // "Loading" text is what a screen reader should hear.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/**
 * `count` placeholder cards, shaped like the rows that are coming.
 *
 * Used by every list screen, which is why the shape is generic - a title line
 * and two shorter detail lines - rather than per-screen. A skeleton that
 * matches the real row to the pixel is a maintenance burden for no gain; what
 * matters is the count, the rhythm and the height.
 */
export function SkeletonList({
  count = 4,
  testID,
}: {
  count?: number;
  testID?: string;
}): React.ReactElement {
  return (
    <View style={styles.skeletonList} testID={testID}>
      <Text style={styles.srOnly} accessibilityLiveRegion="polite">
        Loading
      </Text>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={styles.skeletonCard}>
          <Skeleton width="55%" height={18} />
          <Skeleton width="80%" />
          <Skeleton width="40%" />
        </View>
      ))}
    </View>
  );
}

export function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
  testID,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}): React.ReactElement {
  return (
    <View style={styles.card} testID={testID}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardBody}>{body}</Text>
      {actionLabel && onAction ? (
        <View style={styles.action}>
          <Button label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * A failed load: what went wrong, a Retry, and the request id.
 *
 * The request id is shown on a 5xx only. On a 4xx it is noise - the client
 * asked for something impossible and the id adds nothing - but on a server
 * error it is the one string that finds the request in the backend's pino
 * logs, and this app's user is also its on-call engineer.
 */
export function ErrorState({
  error,
  onRetry,
  retrying = false,
  testID,
}: {
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
  testID?: string;
}): React.ReactElement {
  const requestId =
    error instanceof ApiError && error.statusCode >= 500
      ? error.requestId
      : null;

  return (
    <View style={[styles.card, styles.errorCard]} testID={testID}>
      <Text style={styles.cardTitle}>Could not load this</Text>
      <Text style={styles.cardBody} accessibilityLiveRegion="polite">
        {describeApiError(error)}
      </Text>
      <View style={styles.action}>
        <Button label="Retry" onPress={onRetry} loading={retrying} />
      </View>
      {requestId ? (
        <Text style={styles.requestId}>Reference: {requestId}</Text>
      ) : null}
    </View>
  );
}

/**
 * A first load that cannot happen because the device is offline.
 *
 * Worth its own state, and easy to miss: TanStack Query's default
 * `networkMode: 'online'` does not *fail* a query when there is no
 * connection - it **pauses** it. `status` stays `pending` and `fetchStatus`
 * becomes `paused`, so a screen that only checks `isPending` shows its
 * skeletons forever with no explanation. `isPaused` below is that pair, and
 * every list screen checks it before `isPending`.
 *
 * The pause is the right behaviour - the query runs by itself on reconnect,
 * with no retry logic in the screen - so this is purely about saying so.
 */
export function OfflineState({
  what,
  testID,
}: {
  /** What could not be loaded, e.g. "your workout history". */
  what: string;
  testID?: string;
}): React.ReactElement {
  return (
    <View style={styles.card} testID={testID}>
      <Text style={styles.cardTitle}>You are offline</Text>
      <Text style={styles.cardBody}>
        {what} needs a connection. This will load by itself once you are back
        online.
      </Text>
    </View>
  );
}

/**
 * The footer of an infinite list: a spinner while the next page loads, or the
 * end-of-list line.
 *
 * A spinner is right here, unlike in the initial load: the list is already on
 * screen, so there is no layout to promise - only "more is coming".
 */
export function ListFooter({
  loading,
  reachedEnd,
  endLabel,
}: {
  loading: boolean;
  reachedEnd: boolean;
  endLabel: string;
}): React.ReactElement | null {
  if (loading) {
    return (
      <View style={styles.footer} testID="list-footer-loading">
        <ActivityIndicator color={colors.textMuted} />
      </View>
    );
  }
  if (reachedEnd) {
    return (
      <View style={styles.footer}>
        <Text style={styles.footerText}>{endLabel}</Text>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  skeletonList: {
    gap: spacing.md,
  },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  skeleton: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
  },
  /**
   * Present for screen readers, invisible on screen. Not `display: none` or
   * zero size - either would take it out of the accessibility tree too, which
   * is the opposite of the point.
   */
  srOnly: {
    position: 'absolute',
    left: -10000,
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
  errorCard: {
    borderColor: colors.danger,
  },
  cardTitle: {
    ...typography.heading,
    color: colors.text,
  },
  cardBody: {
    ...typography.body,
    color: colors.textMuted,
  },
  action: {
    paddingTop: spacing.sm,
  },
  requestId: {
    ...typography.caption,
    color: colors.textFaint,
  },
  footer: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
  footerText: {
    ...typography.caption,
    color: colors.textFaint,
  },
});
