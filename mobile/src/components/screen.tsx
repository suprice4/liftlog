import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { colors, spacing } from '@/theme';
import { KeyboardAvoider } from './keyboard-avoider';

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
 *
 * Every screen is also wrapped in `KeyboardAvoider`, rather than each screen
 * with a `TextInput` remembering to add one. That is deliberate: Android is
 * edge-to-edge and its window no longer resizes for the keyboard, so a
 * missing avoider means the input simply sits under it - and the screens that
 * needed one most (the active workout, the set editor, the notes field) were
 * exactly the ones that did not have one. Opting in per screen had already
 * been tried and had already been got wrong.
 *
 * It costs nothing on a screen with no input: `behavior="padding"` adds
 * padding equal to the keyboard height, and with no focused field there is no
 * keyboard, so the padding is zero. Headers stay put because the padding is
 * applied at the bottom of the wrapper, not to the children's offsets.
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
      <KeyboardAvoider>
        <View style={[padded && styles.padded, styles.fill, style]}>
          {children}
        </View>
      </KeyboardAvoider>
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
