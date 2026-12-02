import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { colors, MIN_TOUCH_SIZE, typography } from '@/theme';

/**
 * The signed-in shell.
 *
 * Two tabs for now - Home and Settings. Tasks 9b to 9d add Splits, the active
 * workout and History here. `Tabs` is expo-router's wrapper over React
 * Navigation's bottom tabs, so a file in this folder becomes a tab by being
 * listed below.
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
          // The tab bar sits above the home indicator; React Navigation adds
          // the safe-area inset itself, so this is the bar's own height.
          minHeight: MIN_TOUCH_SIZE + 8,
        },
        tabBarLabelStyle: { ...typography.caption, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="barbell-outline" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="settings-outline" color={color} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
