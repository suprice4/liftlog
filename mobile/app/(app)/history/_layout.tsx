import { Stack } from 'expo-router';
import { colors, typography } from '@/theme';

/**
 * The History tab's own stack: list -> session detail -> exercise history.
 *
 * Same shape as the Splits tab, and for the same reason: each tab keeps its
 * own navigation history, so wandering into a session and switching to the
 * Workout tab and back returns to that session rather than to the list.
 */
export default function HistoryLayout(): React.ReactElement {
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
      <Stack.Screen name="[sessionId]" options={{ title: 'Workout' }} />
      <Stack.Screen
        name="exercise/[exerciseId]"
        options={{ title: 'History' }}
      />
    </Stack>
  );
}
