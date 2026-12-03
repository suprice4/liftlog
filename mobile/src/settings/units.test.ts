import {
  displayToKg,
  formatVolume,
  formatWeight,
  formatWeightValue,
  kgToDisplay,
  LB_PER_KG,
  roundTo,
  stepWeight,
  WEIGHT_STEP,
} from './units';

describe('kgToDisplay', () => {
  it('leaves kilograms alone', () => {
    expect(kgToDisplay(62.5, 'kg')).toBe(62.5);
    expect(kgToDisplay(100, 'kg')).toBe(100);
  });

  it('converts to pounds, rounded to a tenth', () => {
    expect(kgToDisplay(100, 'lb')).toBe(220.5);
    expect(kgToDisplay(20, 'lb')).toBe(44.1);
  });

  it('keeps zero as zero in both units', () => {
    expect(kgToDisplay(0, 'kg')).toBe(0);
    expect(kgToDisplay(0, 'lb')).toBe(0);
  });
});

describe('displayToKg', () => {
  it('rounds kilograms to the two decimals the API allows', () => {
    expect(displayToKg(62.5, 'kg')).toBe(62.5);
    expect(displayToKg(62.567, 'kg')).toBe(62.57);
  });

  it('converts pounds to kilograms', () => {
    expect(displayToKg(220.5, 'lb')).toBe(100.02);
    expect(displayToKg(45, 'lb')).toBe(20.41);
  });
});

/**
 * The property that matters: a weight typed in pounds, stored in kilograms and
 * shown again in pounds has to come back as the same number. If it does not,
 * the user watches their bench press drift down a tenth a week.
 */
describe('the lb -> kg -> lb round trip', () => {
  const COMMON_PLATE_LOADS = [45, 95, 135, 185, 225, 275, 315, 365, 405, 495];

  it.each(COMMON_PLATE_LOADS)('is stable for %i lb', (pounds) => {
    const stored = displayToKg(pounds, 'lb');
    expect(kgToDisplay(stored, 'lb')).toBe(pounds);
  });

  it('is stable for dumbbell weights, which are not plate maths', () => {
    for (const pounds of [5, 10, 12.5, 17.5, 22.5, 55, 70, 100]) {
      expect(kgToDisplay(displayToKg(pounds, 'lb'), 'lb')).toBe(pounds);
    }
  });

  it('is stable for every kg value on the 2.5 kg grid', () => {
    for (let kg = 0; kg <= 300; kg += 2.5) {
      expect(kgToDisplay(displayToKg(kg, 'kg'), 'kg')).toBe(kg);
    }
  });

  it('survives ten round trips without drifting', () => {
    let value = 225;
    for (let i = 0; i < 10; i += 1) {
      value = kgToDisplay(displayToKg(value, 'lb'), 'lb');
    }
    expect(value).toBe(225);
  });
});

describe('roundTo', () => {
  it('rounds half away from zero despite binary floating point', () => {
    // The classic case: 2.675 * 100 is 267.49999999999997 in IEEE 754.
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(roundTo(1.005, 2)).toBe(1.01);
  });

  it('is total for the values that should never reach it', () => {
    expect(roundTo(Number.NaN, 2)).toBe(0);
    expect(roundTo(Number.POSITIVE_INFINITY, 2)).toBe(0);
  });
});

describe('formatWeightValue', () => {
  it('drops a trailing zero', () => {
    expect(formatWeightValue(80, 'kg')).toBe('80');
    expect(formatWeightValue(62.5, 'kg')).toBe('62.5');
  });

  it('shows the converted value in pounds', () => {
    expect(formatWeightValue(100, 'lb')).toBe('220.5');
  });
});

describe('formatWeight', () => {
  it('appends the unit', () => {
    expect(formatWeight(80, 'kg')).toBe('80 kg');
    expect(formatWeight(80, 'lb')).toBe('176.4 lb');
  });

  it('calls zero bodyweight, in both units', () => {
    expect(formatWeight(0, 'kg')).toBe('Bodyweight');
    expect(formatWeight(0, 'lb')).toBe('Bodyweight');
  });
});

describe('stepWeight', () => {
  it('steps by a plate pair in each unit', () => {
    expect(stepWeight(80, 'kg', 1)).toBe(82.5);
    expect(stepWeight(80, 'kg', -1)).toBe(77.5);
    expect(stepWeight(135, 'lb', 1)).toBe(140);
    expect(stepWeight(135, 'lb', -1)).toBe(130);
  });

  it('snaps an off-grid prefill onto the step grid', () => {
    // 61.23 kg is what 135 lb stores as; one press should give a loadable
    // weight, not 63.73.
    expect(stepWeight(61.23, 'kg', 1)).toBe(62.5);
  });

  it('never goes below zero', () => {
    expect(stepWeight(2.5, 'kg', -1)).toBe(0);
    expect(stepWeight(0, 'kg', -1)).toBe(0);
    expect(stepWeight(0, 'lb', -1)).toBe(0);
  });

  it('lands exactly on +5 steps of the increment', () => {
    let value = 135;
    for (let i = 0; i < 5; i += 1) value = stepWeight(value, 'lb', 1);
    expect(value).toBe(135 + 5 * WEIGHT_STEP.lb);
  });
});

describe('formatVolume', () => {
  it('rounds to a whole number and groups thousands', () => {
    expect(formatVolume(4120.5, 'kg')).toBe('4,121 kg');
  });

  it('converts once, at the end', () => {
    expect(formatVolume(1000, 'lb')).toBe(
      `${Math.round(1000 * LB_PER_KG).toLocaleString('en-US')} lb`,
    );
  });
});
