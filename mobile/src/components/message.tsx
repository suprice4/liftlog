import { StyleSheet, Text, View } from 'react-native';
import { ApiError, describeApiError } from '@/api/errors';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The block that shows what the server said. Fed an `unknown` on purpose:
 * every caller has a `catch` or a TanStack Query `error`, and neither is
 * typed, so narrowing lives here rather than in nine screens.
 *
 * On a 5xx the request id is shown. It looks like noise, but it is the only
 * string that finds the request in the backend's pino logs, and this is a
 * portfolio project whose author is also its on-call.
 */
export function ErrorMessage({
  error,
}: {
  error: unknown;
}): React.ReactElement | null {
  if (!error) return null;

  const message = describeApiError(error);
  const requestId =
    error instanceof ApiError && error.statusCode >= 500
      ? error.requestId
      : null;

  return (
    <View style={styles.errorBox} accessibilityLiveRegion="polite">
      <Text style={styles.errorText}>{message}</Text>
      {requestId ? (
        <Text style={styles.requestId}>Reference: {requestId}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  errorBox: {
    backgroundColor: 'rgba(255, 77, 79, 0.12)',
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  errorText: {
    ...typography.body,
    color: colors.text,
  },
  requestId: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
