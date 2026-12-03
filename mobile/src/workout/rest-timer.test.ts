import {
  adjustDuration,
  formatClock,
  formatDuration,
  formatElapsed,
  isRunning,
  remainingFraction,
  remainingSeconds,
  type RestTimerState,
} from './rest-timer';

const START = 1_700_000_000_000;
const timer = (overrides: Partial<RestTimerState> = {}): RestTimerState => ({
  startedAtMs: START,
  durationSeconds: 90,
  ...overrides,
});

describe('remainingSeconds', () => {
  it('is the full duration at the moment it starts', () => {
    expect(remainingSeconds(timer(), START)).toBe(90);
  });

  it('counts down with the wall clock', () => {
    expect(remainingSeconds(timer(), START + 30_000)).toBe(60);
    expect(remainingSeconds(timer(), START + 89_000)).toBe(1);
  });

  /**
   * The case the whole design exists for: the app was suspended for two
   * minutes, so no tick ran. The answer has to come from the clock, not from
   * however many ticks happened to fire.
   */
  it('is correct after the app was backgrounded past the end', () => {
    expect(remainingSeconds(timer(), START + 120_000)).toBe(0);
  });

  it('never goes negative', () => {
    expect(remainingSeconds(timer(), START + 10 * 60_000)).toBe(0);
  });

  it('is zero when idle', () => {
    expect(remainingSeconds(timer({ startedAtMs: null }), START)).toBe(0);
  });

  it('never reads longer than the rest itself if the clock goes backwards', () => {
    // An NTP correction, or the user changing the device time mid-rest. Without
    // the upper clamp this would read 95 seconds of a 90 second rest.
    expect(remainingSeconds(timer(), START - 5_000)).toBe(90);
  });
});

describe('remainingFraction', () => {
  it('runs from one to zero', () => {
    expect(remainingFraction(timer(), START)).toBe(1);
    expect(remainingFraction(timer(), START + 45_000)).toBeCloseTo(0.5, 2);
    expect(remainingFraction(timer(), START + 90_000)).toBe(0);
  });

  it('is zero when idle, and never divides by zero', () => {
    expect(remainingFraction(timer({ startedAtMs: null }), START)).toBe(0);
    expect(remainingFraction(timer({ durationSeconds: 0 }), START)).toBe(0);
  });
});

describe('isRunning', () => {
  it('is true only while there is time left', () => {
    expect(isRunning(timer(), START + 10_000)).toBe(true);
    expect(isRunning(timer(), START + 90_000)).toBe(false);
    expect(isRunning(timer({ startedAtMs: null }), START)).toBe(false);
  });
});

describe('adjustDuration', () => {
  it('adds and removes time without moving the start', () => {
    const longer = adjustDuration(timer(), 15);
    expect(longer.durationSeconds).toBe(105);
    expect(longer.startedAtMs).toBe(START);
    expect(remainingSeconds(longer, START + 30_000)).toBe(75);
  });

  it('clamps to a 15 second floor', () => {
    expect(
      adjustDuration(timer({ durationSeconds: 20 }), -15).durationSeconds,
    ).toBe(15);
    expect(
      adjustDuration(timer({ durationSeconds: 15 }), -15).durationSeconds,
    ).toBe(15);
  });

  it('clamps to fifteen minutes', () => {
    expect(
      adjustDuration(timer({ durationSeconds: 15 * 60 }), 15).durationSeconds,
    ).toBe(15 * 60);
  });
});

describe('formatClock', () => {
  it('pads the seconds', () => {
    expect(formatClock(90)).toBe('1:30');
    expect(formatClock(5)).toBe('0:05');
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(0)).toBe('0:00');
  });

  it('floors a fractional value and never shows a negative', () => {
    expect(formatClock(59.8)).toBe('0:59');
    expect(formatClock(-5)).toBe('0:00');
  });
});

describe('formatElapsed', () => {
  const startedAt = '2026-12-03T10:00:00.000Z';
  const at = (ms: number) => Date.parse(startedAt) + ms;

  it('drops the hours until there are any', () => {
    expect(formatElapsed(startedAt, at(12 * 60_000 + 30_000))).toBe('12:30');
  });

  it('shows hours with padded minutes and seconds', () => {
    expect(formatElapsed(startedAt, at(3600_000 + 4 * 60_000 + 12_000))).toBe(
      '1:04:12',
    );
  });

  it('starts at zero rather than going negative', () => {
    expect(formatElapsed(startedAt, at(-5_000))).toBe('0:00');
  });

  it('is empty for an unparseable timestamp', () => {
    expect(formatElapsed('nope', Date.now())).toBe('');
  });
});

describe('formatDuration', () => {
  it('uses seconds, minutes and hours as appropriate', () => {
    expect(formatDuration(35)).toBe('35 s');
    expect(formatDuration(48 * 60)).toBe('48 min');
    expect(formatDuration(64 * 60)).toBe('1 h 4 min');
    expect(formatDuration(120 * 60)).toBe('2 h');
  });

  it('shows a dash for an unfinished session', () => {
    expect(formatDuration(null)).toBe('—');
  });
});
