import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { describeApiError } from '@/api/errors';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * The non-blocking message bar.
 *
 * Every 409 the splits endpoints can return - 20 splits per user, 14 days per
 * split, 20 exercises per day, a duplicate exercise on a day, a duplicate
 * split or day name - already arrives with a sentence written for a human. The
 * client's job is to show that sentence, not to re-word it: a hand-written
 * "Something went wrong" throws away the only part of the response that tells
 * the user what to do differently.
 *
 * Non-blocking because none of these interrupt a workflow. An `Alert` would
 * demand a tap to dismiss for something the user can simply read and ignore;
 * `Alert` is reserved for the two destructive confirmations.
 */

export type NoticeTone = 'error' | 'info' | 'success';

export interface Notice {
  tone: NoticeTone;
  message: string;
}

const AUTO_DISMISS_MS = 6000;

/**
 * Notice state plus the three ways this app raises one. Returned as an object
 * of stable callbacks so it can be passed to children without re-rendering
 * them on every keystroke in the screen above.
 */
export function useNotice(): {
  notice: Notice | null;
  /** Show a server error verbatim - the usual case. */
  showError: (error: unknown) => void;
  showInfo: (message: string) => void;
  showSuccess: (message: string) => void;
  dismiss: () => void;
} {
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const show = useCallback(
    (next: Notice) => {
      clearTimer();
      setNotice(next);
      // Errors stay until dismissed or replaced: a limit the user has hit is
      // worth re-reading. Info and success are transient.
      if (next.tone !== 'error') {
        timer.current = setTimeout(() => setNotice(null), AUTO_DISMISS_MS);
      }
    },
    [clearTimer],
  );

  // Clearing the timeout on unmount is what stops a setState on a screen that
  // has already been popped off the stack.
  useEffect(() => clearTimer, [clearTimer]);

  return {
    notice,
    showError: useCallback(
      (error: unknown) =>
        show({ tone: 'error', message: describeApiError(error) }),
      [show],
    ),
    showInfo: useCallback(
      (message: string) => show({ tone: 'info', message }),
      [show],
    ),
    showSuccess: useCallback(
      (message: string) => show({ tone: 'success', message }),
      [show],
    ),
    dismiss: useCallback(() => {
      clearTimer();
      setNotice(null);
    }, [clearTimer]),
  };
}

export function NoticeBar({
  notice,
  onDismiss,
}: {
  notice: Notice | null;
  onDismiss: () => void;
}): React.ReactElement | null {
  if (!notice) return null;

  return (
    <Pressable onPress={onDismiss} accessibilityRole="button">
      <View
        style={[styles.bar, toneStyles[notice.tone]]}
        accessibilityLiveRegion="polite"
      >
        <Text style={styles.text}>{notice.message}</Text>
        <Text style={styles.hint}>Tap to dismiss</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  text: {
    ...typography.body,
    color: colors.text,
  },
  hint: {
    ...typography.caption,
    color: colors.textFaint,
  },
});

const toneStyles = {
  error: {
    backgroundColor: 'rgba(255, 77, 79, 0.12)',
    borderColor: colors.danger,
  },
  info: {
    backgroundColor: 'rgba(253, 176, 34, 0.12)',
    borderColor: colors.warning,
  },
  success: {
    backgroundColor: 'rgba(50, 213, 131, 0.12)',
    borderColor: colors.success,
  },
} as const;
