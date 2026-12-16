import { KeyboardAvoidingView, StyleSheet } from 'react-native';

/**
 * Keeps a focused text input above the soft keyboard.
 *
 * Wraps whatever scrolls or holds inputs, inside `Screen`. Every screen with
 * a `TextInput` needs one: without a `behavior`, the view simply stays under
 * the keyboard.
 *
 * ## Why `padding` on both platforms, with no `Platform.OS` branch
 *
 * The obvious-looking `Platform.OS === 'ios' ? 'padding' : 'height'` is a
 * widely copied idiom and it is wrong here, which is why this component
 * exists rather than the idiom being repeated per screen.
 *
 * On Android, Expo apps are **edge-to-edge** (mandatory since SDK 54, with no
 * opt-out), and an edge-to-edge window does not resize when the keyboard
 * opens. `android:windowSoftInputMode` therefore has nothing to act on, which
 * is exactly why Android needs a `KeyboardAvoidingView` at all now - the
 * platform used to handle this and no longer does. Expo's keyboard-handling
 * guide says to set a behavior on both platforms and that `padding` usually
 * works best; `height` is not one of the values it documents, and reports of
 * it leaving a permanent gap under the frame on Android are consistent with
 * that.
 *
 * So: one value, both platforms. A branch here would be a branch that only
 * the Android build exercises, in a project whose entire test suite runs
 * under `jest-expo/ios`.
 *
 * ## The pan trap
 *
 * `android.softwareKeyboardLayoutMode` must never be set to `pan` while this
 * component uses `padding`: the window would pan *and* the view would add
 * padding, moving the input up twice. It is deliberately absent from
 * `app.json` because the Expo config's own default is `resize`. Do not add it
 * as `pan`.
 *
 * ## Offsets
 *
 * No `keyboardVerticalOffset` is passed. That is for a view sitting under a
 * **navigation** header, where the offset is `useHeaderHeight()`. This app
 * sets `headerShown: false` on its tabs and draws its own headers as ordinary
 * in-flow content above the wrapped region, so there is no hidden header
 * height to compensate for. A screen that later gains a real navigation
 * header will need the offset.
 */
export function KeyboardAvoider({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: import('react-native').ViewStyle;
}): React.ReactElement {
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.fill, style]}>
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
