import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { colors, MIN_TOUCH_SIZE, typography } from '@/theme';

/**
 * The signed-in shell: four tabs, in the order a session happens in.
 *
 * Workout first because that is what the app is opened for, Splits second
 * because that is what a workout starts from, History third, Settings last.
 * History is still a placeholder (Task 9d).
 *
 * Both `(workout)` and `splits` are folders with their own `_layout.tsx`, so
 * those tabs hold whole navigation stacks while the tab bar stays put. The
 * difference is the parentheses: `(workout)` is a *group*, invisible in the
 * URL, so its index stays at `/` - which is where the auth guard redirects -
 * while `splits` is a real path segment. In web-React terms the Tabs navigator is the outer `<Routes>` and each
 * tab can own a nested one; unlike the web, each tab keeps its own history, so
 * switching away from a split and back returns to that split rather than to
 * the list.
 *
 * Since SDK 58 only the screens declared here appear in the bar at all, so a
 * route that should stay out of it needs an explicit entry with `href: null`.
 *
 * The icons take their colour from `focused` and the theme rather than from
 * the `color` argument. React Native 0.88 widened `ColorValue` to
 * `string | number | NativeColorValue | null`, which @expo/vector-icons does
 * not accept, and threading that union through a `??` and a cast would be
 * noise in exchange for a value this app already knows. The labels still use
 * tabBarActiveTintColor, so the two cannot drift.
 */
export default function AppLayout(): React.ReactElement {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          // The tab bar sits above the home indicator; the navigator adds the
          // safe-area inset itself, so this is the bar's own height.
          minHeight: MIN_TOUCH_SIZE + 8,
        },
        tabBarLabelStyle: { ...typography.caption, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="(workout)"
        options={{
          title: 'Workout',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="barbell-outline"
              color={focused ? colors.accent : colors.textFaint}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="splits"
        options={{
          title: 'Splits',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="calendar-outline"
              color={focused ? colors.accent : colors.textFaint}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="time-outline"
              color={focused ? colors.accent : colors.textFaint}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="settings-outline"
              color={focused ? colors.accent : colors.textFaint}
              size={size}
            />
          ),
        }}
      />
    </Tabs>
  );
}
