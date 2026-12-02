/**
 * Which route the user belongs on, as a pure function.
 *
 * expo-router is file-based routing, the way Next.js app router is: a file at
 * `app/(auth)/login.tsx` is the route `/login`, and a folder in parentheses is
 * a "group" - it organises files and shares a layout without adding a URL
 * segment, so `app/(app)/index.tsx` is `/`, not `/app`. Groups are how one
 * app holds a signed-out shell and a signed-in shell side by side.
 *
 * `useSegments()` returns the current route as its segments, with the group
 * names included: `['(auth)', 'login']` or `['(app)', 'settings']`. The guard
 * itself is kept out of the component so it can be unit tested without a
 * router, a renderer or a navigation mock.
 */

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export const AUTH_GROUP = '(auth)';
export const LOGIN_ROUTE = '/login';
export const HOME_ROUTE = '/';

/**
 * Returns the route to redirect to, or null to stay put.
 *
 * While `loading`, it always returns null. That is the "no flash of the wrong
 * screen" rule: until the stored token has been checked we do not know which
 * shell is correct, so the splash screen stays up and nothing is rendered
 * rather than guessing and correcting a frame later.
 */
export function resolveRedirect(
  status: AuthStatus,
  segments: readonly string[],
): typeof LOGIN_ROUTE | typeof HOME_ROUTE | null {
  if (status === 'loading') return null;

  const inAuthGroup = segments[0] === AUTH_GROUP;

  if (status === 'signedOut') {
    return inAuthGroup ? null : LOGIN_ROUTE;
  }

  // Signed in: the login and register screens are the only wrong place to be.
  return inAuthGroup ? HOME_ROUTE : null;
}
