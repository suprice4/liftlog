import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/theme';
import {
  formatClock,
  REST_ADJUST_SECONDS,
  remainingFraction,
  remainingSeconds,
  type RestTimerState,
} from './rest-timer';
import { useNow } from './use-now';

/** Twice a second: smooth enough for a bar, cheap enough to ignore. */
const TICK_MS = 500;

/**
 * The rest countdown, pinned above the input row.
 *
 * In-app only. A background notification at zero would be better - that is
 * what a dedicated gym app does - but it needs expo-notifications, and on iOS
 * Expo Go cannot deliver a *remote* push since SDK 53; **local** scheduled
 * notifications still work in Expo Go, which is all a rest timer needs. It was
 * left out here because the screen keeps the device awake anyway, so the timer
 * is visible whenever it is running. Worth adding the moment the phone starts
 * going into a pocket mid-session.
 *
 * The haptic at zero is the part that matters in a loud gym: a buzz you feel
 * through your leg, not a sound you will not hear. `notificationAsync` is the
 * iOS "notification" haptic pattern rather than a plain impact, because it is
 * distinct from every tap in the app.
 */
export function RestBar({
  timer,
  onAdjust,
  onDismiss,
}: {
  timer: RestTimerState;
  onAdjust: (deltaSeconds: number) => void;
  onDismiss: () => void;
}): React.ReactElement | null {
  const active = timer.startedAtMs !== null;
  const now = useNow(active ? TICK_MS : null);
  const remaining = remainingSeconds(timer, now);
  const isOver = active && remaining === 0;

  /**
   * Fires once, on the transition to zero: `isOver` is a boolean, so the
   * effect re-runs only when it flips, not on every tick. Tied to
   * `startedAtMs` as well so that restarting the timer re-arms it.
   */
  useEffect(() => {
    if (!isOver) return;
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => {
      // A device with haptics disabled, or a simulator. Not worth surfacing.
    });
  }, [isOver, timer.startedAtMs]);

  if (!active) return null;

  const fraction = remainingFraction(timer, now);

  return (
    <View style={[styles.bar, isOver && styles.barOver]}>
      {/* The progress fill is a plain View whose width is a percentage - no
          animation library needed, since it only changes twice a second. */}
      <View
        style={[styles.fill, { width: `${Math.round(fraction * 100)}%` }]}
      />

      <View style={styles.content}>
        <Text style={styles.label}>
          {isOver ? 'Rest done' : `Rest ${formatClock(remaining)}`}
        </Text>

        <View style={styles.actions}>
          {isOver ? null : (
            <>
              <RestButton
                label={`-${REST_ADJUST_SECONDS}s`}
                onPress={() => onAdjust(-REST_ADJUST_SECONDS)}
              />
              <RestButton
                label={`+${REST_ADJUST_SECONDS}s`}
                onPress={() => onAdjust(REST_ADJUST_SECONDS)}
              />
            </>
          )}
          <RestButton
            label={isOver ? 'Dismiss' : 'Skip'}
            onPress={onDismiss}
            emphasis
          />
        </View>
      </View>
    </View>
  );
}

function RestButton({
  label,
  onPress,
  emphasis = false,
}: {
  label: string;
  onPress: () => void;
  emphasis?: boolean;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
      style={({ pressed }) => [
        styles.restButton,
        emphasis && styles.restButtonEmphasis,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.restButtonText,
          emphasis && styles.restButtonTextEmphasis,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
    justifyContent: 'center',
    minHeight: 52,
  },
  barOver: {
    borderColor: colors.success,
  },
  fill: {
    // Anchored left and stretched vertically; the width is the progress, so
    // `right` is deliberately left unset rather than using absoluteFill.
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 90, 54, 0.18)',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  label: {
    ...typography.bodyStrong,
    color: colors.text,
    // Fixed width so the row does not jiggle as the digits change.
    minWidth: 96,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  restButton: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  restButtonEmphasis: {
    borderColor: colors.accent,
  },
  restButtonText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  restButtonTextEmphasis: {
    color: colors.accent,
  },
  pressed: {
    opacity: 0.7,
  },
});
