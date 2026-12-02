import { HOME_ROUTE, LOGIN_ROUTE, resolveRedirect } from './redirect';

describe('resolveRedirect', () => {
  it('stays put while the stored token is still being checked', () => {
    // The "no flash of the wrong screen" rule: no decision until we know.
    expect(resolveRedirect('loading', [])).toBeNull();
    expect(resolveRedirect('loading', ['(app)'])).toBeNull();
    expect(resolveRedirect('loading', ['(auth)', 'login'])).toBeNull();
  });

  it('sends a signed-out user to login from anywhere in the app shell', () => {
    expect(resolveRedirect('signedOut', ['(app)'])).toBe(LOGIN_ROUTE);
    expect(resolveRedirect('signedOut', ['(app)', 'settings'])).toBe(
      LOGIN_ROUTE,
    );
    // The very first frame, before any group has been entered.
    expect(resolveRedirect('signedOut', [])).toBe(LOGIN_ROUTE);
  });

  it('leaves a signed-out user alone inside the auth group', () => {
    expect(resolveRedirect('signedOut', ['(auth)', 'login'])).toBeNull();
    expect(resolveRedirect('signedOut', ['(auth)', 'register'])).toBeNull();
  });

  it('sends a signed-in user out of the auth group', () => {
    expect(resolveRedirect('signedIn', ['(auth)', 'login'])).toBe(HOME_ROUTE);
    expect(resolveRedirect('signedIn', ['(auth)', 'register'])).toBe(
      HOME_ROUTE,
    );
  });

  it('leaves a signed-in user alone in the app shell', () => {
    expect(resolveRedirect('signedIn', ['(app)'])).toBeNull();
    expect(resolveRedirect('signedIn', ['(app)', 'settings'])).toBeNull();
    expect(resolveRedirect('signedIn', [])).toBeNull();
  });

  it('is idempotent: applying the result again changes nothing', () => {
    // Guards against a redirect loop, which on a phone looks like a frozen
    // app rather than a stack overflow.
    expect(resolveRedirect('signedOut', ['(auth)', 'login'])).toBeNull();
    expect(resolveRedirect('signedIn', ['(app)', 'index'])).toBeNull();
  });
});
