import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { colors, spacing } from '@/theme';

/**
 * The outermost element of every screen.
 *
 * `SafeAreaView` from react-native-safe-area-context (not the one in
 * react-native, which only handles the top on iOS) insets the content past
 * the iPhone X notch and the home indicator. Without it, a title sits under
 * the notch and a button sits under the swipe-up bar, which is both ugly and
 * untappable.
 *
 * `edges` is adjustable because a screen inside the tab bar should not inset
 * the bottom twice - the tab bar already does.
 */
export function Screen({
  children,
  edges = ['top', 'bottom', 'left', 'right'],
  padded = true,
  style,
}: {
  children: React.ReactNode;
  edges?: readonly Edge[];
  padded?: boolean;
  style?: ViewStyle;
}): React.ReactElement {
  return (
    <SafeAreaView style={styles.safeArea} edges={edges}>
      <View style={[padded && styles.padded, styles.fill, style]}>
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  fill: {
    flex: 1,
  },
  padded: {
    paddingHorizontal: spacing.lg,
  },
});
