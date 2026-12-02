import { Stack } from 'expo-router';
import { colors } from '@/theme';

/**
 * The signed-out shell: login and register. A plain Stack with no header -
 * both screens draw their own title, which gives more room for the form on a
 * 375x812pt screen.
 */
export default function AuthLayout(): React.ReactElement {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
    </Stack>
  );
}
