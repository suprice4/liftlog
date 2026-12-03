import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * A filter pill. Smaller than the 44pt minimum on purpose - the chips sit in a
 * horizontal row and a 44pt-tall chip row eats a sixth of an iPhone X screen -
 * so the tap target is widened instead with `hitSlop`, which extends the
 * pressable area past the drawn bounds. The effective target is still 44pt.
 */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.label, selected && styles.labelSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  label: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  labelSelected: {
    color: colors.onAccent,
  },
  pressed: {
    opacity: 0.75,
  },
});
