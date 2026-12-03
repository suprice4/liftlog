import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  queryClient,
  startAppFocusTracking,
  startOnlineTracking,
} from '@/api/query-client';
import { AuthProvider, useAuth } from '@/auth/auth-context';
import { resolveRedirect } from '@/auth/redirect';
import { ServerGate } from '@/components/server-gate';
import { SettingsProvider } from '@/settings/settings-context';
import { hideSplashOnce } from '@/splash';
import { colors } from '@/theme';

/**
 * The root layout. In expo-router, `app/_layout.tsx` is the shell every route
 * renders inside - the Next.js `app/layout.tsx` equivalent - so it is where
 * app-wide providers go.
 *
 * Order matters: the query client has to be above the auth provider, because
 * signing out clears the query cache.
 */
export default function RootLayout(): React.ReactElement {
  // Tells TanStack Query when the app is in the foreground, so a query that
  // went stale while the phone was in a pocket refetches on return.
  useEffect(() => startAppFocusTracking(), []);

  // And when it is online, which is what lets a set logged in a basement
  // pause instead of failing, and resume when the signal comes back.
  useEffect(() => {
    startOnlineTracking();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          {/* Unit and rest-timer preferences. Below the query client because
              nothing it holds is server state, above the navigator because
              every screen reads the unit. */}
          <SettingsProvider>
            <ServerGate>
              <RootNavigator />
            </ServerGate>
          </SettingsProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

/**
 * The auth guard. Two route groups exist - `(auth)` for the signed-out shell
 * and `(app)` for the signed-in one - and this decides which the current user
 * belongs in. The decision itself is `resolveRedirect`, a pure function in
 * src/auth/redirect.ts, so it can be unit tested without a navigator.
 */
function RootNavigator(): React.ReactElement | null {
  const { status } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const target = resolveRedirect(status, segments);

  useEffect(() => {
    // `replace`, not `push`: there is no back-stack entry worth keeping for a
    // screen the user was never allowed to see.
    if (target) router.replace(target);
  }, [target, router]);

  useEffect(() => {
    if (status !== 'loading') hideSplashOnce();
  }, [status]);

  // Render no navigator at all until the stored token has been checked. This
  // is the other half of "no flash of the wrong screen": the splash screen is
  // still up, so there is nothing to flash.
  if (status === 'loading') return null;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'fade',
      }}
    >
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(app)" />
    </Stack>
  );
}
