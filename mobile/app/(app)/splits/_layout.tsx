import { Stack } from 'expo-router';
import { colors, typography } from '@/theme';

/**
 * The Splits tab's own navigation stack.
 *
 * A `Stack` is the push/pop navigator: each screen slides in over the last and
 * the header gets a back button for free. That is the native idiom and it is
 * also why the detail screen needs no "back" of its own.
 *
 * `picker` is declared with `presentation: 'modal'`, which on iOS is the sheet
 * that slides up from the bottom and can be swiped away. It is the right form
 * for the exercise picker: it is a detour from editing a day, not a place you
 * navigate *to*, and the swipe-down dismissal means "never mind" without a
 * Cancel button.
 *
 * Headers are shown here, unlike the tab screens, because a pushed screen
 * needs the back affordance. The styling repeats the theme rather than
 * importing a shared object - `screenOptions` is a plain object, not a
 * component, so there is nothing to abstract over yet.
 */
export default function SplitsLayout(): React.ReactElement {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { ...typography.heading, color: colors.text },
        headerTintColor: colors.accent,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="new" options={{ title: 'New split' }} />
      <Stack.Screen name="templates" options={{ title: 'Templates' }} />
      <Stack.Screen name="[splitId]" options={{ title: 'Split' }} />
      <Stack.Screen
        name="picker"
        options={{ title: 'Add an exercise', presentation: 'modal' }}
      />
    </Stack>
  );
}
