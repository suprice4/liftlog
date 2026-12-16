import { fireEvent, render } from '@testing-library/react-native';
import type { CoachAdvice } from '@/coach/coach';
import type { WarmupSuggestion } from '@/coach/warmups';
import { DEFAULT_REP_RANGE } from '@/settings/rep-range';
import { CoachPanel } from './coach-panel';

/**
 * The panel that renders the coach on the active workout screen.
 *
 * The behaviour worth pinning is not the layout but the two guarantees the
 * module header makes: it renders **nothing** when there is nothing to say,
 * and it **never logs anything by itself** - a warm-up reaches the log only
 * from a tap. The second is the one that would corrupt data if it broke, so
 * it is asserted directly rather than inferred from the absence of a call.
 */
const warmup = (percent: number, weightKg: number): WarmupSuggestion => ({
  key: `warmup-${percent}`,
  weightKg,
  reps: percent === 0.5 ? 5 : 1,
  repsLabel: percent === 0.5 ? '4–6' : '1',
  percent,
});

function advice(overrides: Partial<CoachAdvice> = {}): CoachAdvice {
  return {
    next: {
      kind: 'beatLastTime',
      weightKg: 80,
      targetReps: 10,
      lastWeightKg: 80,
      lastReps: 9,
      range: DEFAULT_REP_RANGE,
    },
    warmups: [],
    range: DEFAULT_REP_RANGE,
    rangeSource: 'setting',
    ...overrides,
  };
}

const handlers = () => ({
  onLogWarmup: jest.fn(),
  onDismissWarmup: jest.fn(),
});

describe('CoachPanel', () => {
  it('renders nothing when there is no advice at all', async () => {
    // A lift with no history. An empty bordered box saying "no advice" is
    // worse than silence.
    const view = await render(
      <CoachPanel
        coach={advice({ next: null, warmups: [] })}
        unit="kg"
        busy={false}
        {...handlers()}
      />,
    );

    expect(view.toJSON()).toBeNull();
  });

  it('shows the suggestion with its evidence and its reason', async () => {
    const view = await render(
      <CoachPanel coach={advice()} unit="kg" busy={false} {...handlers()} />,
    );

    expect(view.getByText('Last: 80 kg × 9 → aim 10')).toBeTruthy();
    expect(view.getByText(/Beat last time by a rep\./)).toBeTruthy();
  });

  it('says where the range came from, so a target never looks invented', async () => {
    const fromPlan = await render(
      <CoachPanel
        coach={advice({ rangeSource: 'plan', range: { min: 3, max: 5 } })}
        unit="kg"
        busy={false}
        {...handlers()}
      />,
    );

    expect(fromPlan.getByText(/Plan: 3–5\./)).toBeTruthy();
  });

  it('names the default when the range came from the setting', async () => {
    const view = await render(
      <CoachPanel coach={advice()} unit="kg" busy={false} {...handlers()} />,
    );

    expect(view.getByText(/Default: 8–12\./)).toBeTruthy();
  });

  it('lists the warm-ups with their percentages', async () => {
    const view = await render(
      <CoachPanel
        coach={advice({ warmups: [warmup(0.5, 50), warmup(0.875, 87.5)] })}
        unit="kg"
        busy={false}
        {...handlers()}
      />,
    );

    expect(view.getByText('50 kg × 4–6')).toBeTruthy();
    expect(view.getByText('87.5 kg × 1')).toBeTruthy();
    expect(view.getByText('50%')).toBeTruthy();
    expect(view.getByText('88%')).toBeTruthy();
  });

  it('logs nothing until a warm-up is tapped', async () => {
    const spies = handlers();

    await render(
      <CoachPanel
        coach={advice({ warmups: [warmup(0.5, 50)] })}
        unit="kg"
        busy={false}
        {...spies}
      />,
    );

    // The guarantee that matters: rendering is not logging.
    expect(spies.onLogWarmup).not.toHaveBeenCalled();
  });

  it('logs the tapped warm-up, with its own weight and reps', async () => {
    const spies = handlers();
    const view = await render(
      <CoachPanel
        coach={advice({ warmups: [warmup(0.5, 50)] })}
        unit="kg"
        busy={false}
        {...spies}
      />,
    );

    await fireEvent.press(view.getByLabelText(/^Log warm-up, 50 kg × 4–6/));

    expect(spies.onLogWarmup).toHaveBeenCalledWith(
      expect.objectContaining({ weightKg: 50, reps: 5, key: 'warmup-0.5' }),
    );
    expect(spies.onDismissWarmup).not.toHaveBeenCalled();
  });

  it('dismisses by key, without logging', async () => {
    const spies = handlers();
    const view = await render(
      <CoachPanel
        coach={advice({ warmups: [warmup(0.5, 50)] })}
        unit="kg"
        busy={false}
        {...spies}
      />,
    );

    await fireEvent.press(view.getByLabelText('Dismiss warm-up, 50 kg × 4–6'));

    expect(spies.onDismissWarmup).toHaveBeenCalledWith('warmup-0.5');
    expect(spies.onLogWarmup).not.toHaveBeenCalled();
  });

  it('does not log while a mutation is in flight', async () => {
    const spies = handlers();
    const view = await render(
      <CoachPanel
        coach={advice({ warmups: [warmup(0.5, 50)] })}
        unit="kg"
        busy
        {...spies}
      />,
    );

    await fireEvent.press(view.getByLabelText(/^Log warm-up, 50 kg × 4–6/));

    expect(spies.onLogWarmup).not.toHaveBeenCalled();
  });

  it('renders warm-ups with no suggestion behind them', async () => {
    // Reachable: a longer session than last time has no reference for set k
    // but the warm-ups were computed from working set 1.
    const view = await render(
      <CoachPanel
        coach={advice({ next: null, warmups: [warmup(0.5, 50)] })}
        unit="kg"
        busy={false}
        {...handlers()}
      />,
    );

    expect(view.getByText('50 kg × 4–6')).toBeTruthy();
  });

  it('describes weights in the display unit', async () => {
    const view = await render(
      <CoachPanel
        coach={advice({
          next: {
            kind: 'addWeight',
            weightKg: 102.5,
            targetReps: 8,
            lastWeightKg: 100,
            lastReps: 12,
            range: DEFAULT_REP_RANGE,
          },
        })}
        unit="kg"
        busy={false}
        {...handlers()}
      />,
    );

    expect(view.getByText('Last: 100 kg × 12 → try 102.5 kg × 8')).toBeTruthy();
  });
});
