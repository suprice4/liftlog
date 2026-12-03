import { formatApiTarget, formatBuildLine, type BuildInfo } from './build-info';

/**
 * Only the pure formatters are tested. `BUILD_INFO` itself is assembled from
 * values a bundler substitutes at build time and from a native module, so a
 * test cannot vary them - asserting on it would only restate the mock.
 */
function info(overrides: Partial<BuildInfo> = {}): BuildInfo {
  return {
    version: '0.1.0',
    buildNumber: '42',
    gitSha: 'a1b2c3d',
    apiBaseUrl: 'https://liftlog-api-ddli.onrender.com',
    ...overrides,
  };
}

describe('formatBuildLine', () => {
  it('reads as one line a bug report can quote', () => {
    expect(formatBuildLine(info())).toBe('v0.1.0 (42) · a1b2c3d');
  });

  it('says "local build" rather than leaving a gap when there is no SHA', () => {
    expect(formatBuildLine(info({ gitSha: null, buildNumber: 'dev' }))).toBe(
      'v0.1.0 (dev) · local build',
    );
  });
});

describe('formatApiTarget', () => {
  it('drops the scheme, which is noise on a phone', () => {
    expect(formatApiTarget(info())).toBe('liftlog-api-ddli.onrender.com');
  });

  it('leaves a host with a port intact', () => {
    expect(
      formatApiTarget(info({ apiBaseUrl: 'http://192.168.1.5:3000' })),
    ).toBe('192.168.1.5:3000');
  });
});
