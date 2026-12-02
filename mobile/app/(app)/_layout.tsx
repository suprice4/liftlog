import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { colors, MIN_TOUCH_SIZE, typography } from '@/theme';

/**
 * The signed-in shell.
 *
 * Two tabs for now - Home and Settings. Tasks 9b to 9d add Splits, the active
 * workout and History here. A file in this folder becomes a tab by being
 * listed below; since SDK 58, only the screens declared here are shown at all,
 * so a route that should stay out of the bar needs an explicit entry with
 * `href: null`.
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
        name="index"
        options={{
          title: 'Home',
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
