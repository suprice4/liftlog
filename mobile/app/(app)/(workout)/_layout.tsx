import { Stack } from 'expo-router';
import { colors, typography } from '@/theme';

/**
 * The Workout tab's stack: the start/resume screen, and the active session.
 *
 * `(workout)` is a *group* - parentheses mean the folder organises files
 * without adding a URL segment - so `(workout)/index.tsx` is still `/`, which
 * is what the auth guard redirects to. The group exists only to give this tab
 * a stack of its own, the same way `splits/` does; the difference is that
 * `splits` is a real path segment and this one must not be.
 *
 * The active session screen hides its header and draws its own, because it
 * needs the elapsed time and a Finish button in that space.
 */
export default function WorkoutLayout(): React.ReactElement {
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
      <Stack.Screen
        name="session/[sessionId]"
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="exercise/[exerciseId]"
        options={{ title: 'History' }}
      />
    </Stack>
  );
}
