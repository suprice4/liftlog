import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet } from 'react-native';
import { colors, MIN_TOUCH_SIZE, radius } from '@/theme';

/**
 * A square icon-only button: the ↑ / ↓ / ✕ controls in edit mode.
 *
 * `accessibilityLabel` is required rather than optional. An icon button has no
 * text, so without a label VoiceOver reads it as "button" and the screen
 * becomes unusable - and TypeScript is a better reminder than a code review.
 *
 * The icon colour comes from the theme rather than from props because React
 * Native 0.88 widened `ColorValue` in a way @expo/vector-icons does not
 * accept; same reason as the tab bar icons.
 */
export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  disabled = false,
  tone = 'default',
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Ionicons
        name={icon}
        size={20}
        color={tone === 'danger' ? colors.danger : colors.text}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: MIN_TOUCH_SIZE,
    height: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.3,
  },
});
