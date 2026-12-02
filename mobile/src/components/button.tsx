import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, MIN_TOUCH_SIZE, radius, spacing, typography } from '@/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

/**
 * React Native has no `<button>`. `Pressable` is the primitive: it reports
 * press state so the style can react, and unlike the older TouchableOpacity it
 * does not animate opacity for you, which keeps the look consistent.
 *
 * Minimum height is the theme's 44pt tap target. `disabled` also covers
 * `loading`, so a double tap cannot fire a mutation twice.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
}): React.ReactElement {
  const inert = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inert, busy: loading }}
      accessibilityLabel={label}
      disabled={inert}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variantStyles[variant].container,
        pressed && !inert && styles.pressed,
        inert && styles.inert,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator
            color={variant === 'primary' ? colors.onAccent : colors.text}
            size="small"
          />
        ) : (
          <Text style={[styles.label, variantStyles[variant].label]}>
            {label}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: MIN_TOUCH_SIZE + 4,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    borderWidth: 1,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_SIZE,
  },
  label: {
    ...typography.bodyStrong,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
  inert: {
    opacity: 0.45,
  },
});

const variantStyles = {
  primary: StyleSheet.create({
    container: { backgroundColor: colors.accent, borderColor: colors.accent },
    label: { color: colors.onAccent },
  }),
  secondary: StyleSheet.create({
    container: { backgroundColor: colors.surface, borderColor: colors.border },
    label: { color: colors.text },
  }),
  danger: StyleSheet.create({
    container: { backgroundColor: 'transparent', borderColor: colors.danger },
    label: { color: colors.danger },
  }),
  ghost: StyleSheet.create({
    container: { backgroundColor: 'transparent', borderColor: 'transparent' },
    label: { color: colors.textMuted },
  }),
} as const;
