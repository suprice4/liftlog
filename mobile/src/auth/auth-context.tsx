import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import {
  api,
  call,
  callEmpty,
  setAccessToken,
  setUnauthorizedHandler,
} from '@/api/client';
import { ApiError } from '@/api/errors';
import type { User } from '@/api/types';
import type { AuthStatus } from './redirect';
import { deleteToken, readToken, writeToken } from './token-store';

/**
 * Who is signed in.
 *
 * This is the one piece of "server state" that is deliberately *not* in
 * TanStack Query: the router has to make a synchronous decision about which
 * shell to render on the very first frame, and a query's `isPending` is not a
 * clean three-way answer to "signed in, signed out, or still finding out".
 * The user object is kept here, and `/auth/me` is called once at launch.
 */
export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  signIn: (input: { email: string; password: string }) => Promise<void>;
  signUp: (input: {
    email: string;
    password: string;
    name?: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  /** Re-confirms the password, then deletes the account and signs out. */
  deleteAccount: (password: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return value;
}

export function AuthProvider({
  children,
}: PropsWithChildren): React.ReactElement {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const queryClient = useQueryClient();

  /**
   * Everything that has to happen to end a session, in one place: drop the
   * Keychain entry, drop the in-memory token, drop every cached query (one
   * user's exercises must never be shown to the next), then flip the state
   * that moves the router.
   */
  const clearSession = useCallback(async () => {
    setAccessToken(null);
    await deleteToken();
    queryClient.clear();
    setUser(null);
    setStatus('signedOut');
  }, [queryClient]);

  /**
   * The 401 middleware fires from outside React, possibly during a render, so
   * it goes through a ref. Without it, the handler registered on mount would
   * close over a stale `clearSession`.
   *
   * The write is in an effect, not in the render body: React 19's `refs` rule
   * forbids touching `.current` during render, and with the React Compiler
   * enabled a render-phase write is genuinely unsafe - a render can be thrown
   * away, and the ref mutation would not be. `useRef(clearSession)` seeds it,
   * so it is never null even before the first effect runs.
   */
  const clearSessionRef = useRef(clearSession);
  useEffect(() => {
    clearSessionRef.current = clearSession;
  }, [clearSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void clearSessionRef.current();
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  /**
   * Launch: is there a token, and is it still good? A stored token can be
   * expired (7 days) or signed with a rotated secret, and the only way to
   * know is to ask. Until that answers, `status` stays 'loading' and the
   * splash screen stays up.
   */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const token = await readToken();
      if (cancelled) return;

      if (!token) {
        setStatus('signedOut');
        return;
      }

      setAccessToken(token);
      try {
        const me = await call(() => api.GET('/auth/me', {}));
        if (cancelled) return;
        setUser(me);
        setStatus('signedIn');
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.isUnauthorized) {
          // Expired or revoked. Throw it away and start clean.
          await clearSessionRef.current();
          return;
        }
        // The server is unreachable or broken. The token may well be fine,
        // but there is no way to use the app without the API, so the login
        // screen - which can show the real error on the next attempt - is the
        // honest place to land. The token is kept, so a later launch on a
        // working connection signs straight back in.
        setStatus('signedOut');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const adoptSession = useCallback(
    async (accessToken: string, nextUser: User) => {
      await writeToken(accessToken);
      setAccessToken(accessToken);
      setUser(nextUser);
      setStatus('signedIn');
    },
    [],
  );

  const signIn = useCallback<AuthContextValue['signIn']>(
    async ({ email, password }) => {
      const result = await call(() =>
        api.POST('/auth/login', { body: { email, password } }),
      );
      await adoptSession(result.accessToken, result.user);
    },
    [adoptSession],
  );

  const signUp = useCallback<AuthContextValue['signUp']>(
    async ({ email, password, name }) => {
      const result = await call(() =>
        // `name` is optional on the DTO, so it is omitted rather than sent as
        // an empty string, which @MaxLength would accept and store as "".
        api.POST('/auth/register', {
          body:
            name === undefined
              ? { email, password }
              : { email, password, name },
        }),
      );
      await adoptSession(result.accessToken, result.user);
    },
    [adoptSession],
  );

  const signOut = useCallback<AuthContextValue['signOut']>(async () => {
    // There is no server-side logout: the token is stateless and valid until
    // it expires. Dropping it from the Keychain is the whole of signing out.
    // A revocation list is part of the refresh-token stretch goal.
    await clearSession();
  }, [clearSession]);

  const deleteAccount = useCallback<AuthContextValue['deleteAccount']>(
    async (password) => {
      await callEmpty(() => api.DELETE('/users/me', { body: { password } }));
      await clearSession();
    },
    [clearSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, signIn, signUp, signOut, deleteAccount }),
    [status, user, signIn, signUp, signOut, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
