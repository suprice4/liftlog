import type { Exercise } from '@/api/types';
import {
  applyPickerFilter,
  availableMuscleGroups,
  canOfferCreate,
  createFooterState,
  selectablePool,
} from './picker-filter';

function exercise(
  id: string,
  name: string,
  muscleGroup: Exercise['muscleGroup'],
  isCustom = false,
): Exercise {
  return {
    id,
    name,
    muscleGroup,
    equipment: 'BARBELL',
    isCustom,
  } as Exercise;
}

const library = [
  exercise('1', 'Barbell Bench Press', 'CHEST'),
  exercise('2', 'Incline Dumbbell Press', 'CHEST'),
  exercise('3', 'Back Squat', 'QUADS'),
  exercise('4', 'Pec Deck', 'CHEST', true),
  exercise('5', 'Barbell Row', 'BACK'),
];

describe('selectablePool', () => {
  it('hides the exercises already on the day', () => {
    const pool = selectablePool(library, ['1', '3']);
    expect(pool.map((item) => item.id)).toEqual(['2', '4', '5']);
  });

  it('returns everything when the day is empty', () => {
    expect(selectablePool(library, [])).toHaveLength(5);
  });

  it('can end up empty when the day holds the whole library', () => {
    expect(selectablePool(library, ['1', '2', '3', '4', '5'])).toEqual([]);
  });
});

describe('availableMuscleGroups', () => {
  it('lists only the groups present in the pool, in reading order', () => {
    expect(availableMuscleGroups(library)).toEqual(['CHEST', 'BACK', 'QUADS']);
  });

  it('never offers a chip that would filter to nothing', () => {
    // The default library has no forearm lift, which is the case that made
    // deriving the chips from the data necessary in the first place.
    expect(availableMuscleGroups(library)).not.toContain('FOREARMS');
  });

  it('drops a group once its only exercise is already on the day', () => {
    const pool = selectablePool(library, ['3']);
    expect(availableMuscleGroups(pool)).toEqual(['CHEST', 'BACK']);
  });

  it('is empty for an empty pool', () => {
    expect(availableMuscleGroups([])).toEqual([]);
  });
});

describe('applyPickerFilter', () => {
  it('matches a substring of the name, case-insensitively', () => {
    const results = applyPickerFilter(library, {
      search: 'press',
      muscleGroup: null,
    });
    expect(results.map((item) => item.name)).toEqual([
      'Barbell Bench Press',
      'Incline Dumbbell Press',
    ]);
  });

  it('filters by muscle group', () => {
    const results = applyPickerFilter(library, {
      search: '',
      muscleGroup: 'CHEST',
    });
    expect(results).toHaveLength(3);
  });

  it('applies the search and the chip together', () => {
    const results = applyPickerFilter(library, {
      search: 'barbell',
      muscleGroup: 'BACK',
    });
    expect(results.map((item) => item.name)).toEqual(['Barbell Row']);
  });

  it('sorts custom exercises first, then alphabetically', () => {
    const results = applyPickerFilter(library, {
      search: '',
      muscleGroup: 'CHEST',
    });
    expect(results.map((item) => item.name)).toEqual([
      'Pec Deck',
      'Barbell Bench Press',
      'Incline Dumbbell Press',
    ]);
  });

  it('ignores surrounding space in the search box', () => {
    expect(
      applyPickerFilter(library, { search: '  squat  ', muscleGroup: null }),
    ).toHaveLength(1);
  });

  it('returns nothing for a search that matches nothing', () => {
    expect(
      applyPickerFilter(library, { search: 'zercher', muscleGroup: null }),
    ).toEqual([]);
  });

  it('does not mutate the input order', () => {
    applyPickerFilter(library, { search: '', muscleGroup: null });
    expect(library[0]?.name).toBe('Barbell Bench Press');
  });
});

describe('canOfferCreate', () => {
  it('stays quiet until there is something worth naming', () => {
    expect(canOfferCreate('')).toBe(false);
    expect(canOfferCreate(' ')).toBe(false);
    expect(canOfferCreate('p')).toBe(false);
  });

  it('offers once two characters have been typed', () => {
    expect(canOfferCreate('pe')).toBe(true);
    expect(canOfferCreate(' Pec Deck ')).toBe(true);
  });

  it('refuses a name the backend would reject for length', () => {
    expect(canOfferCreate('x'.repeat(201))).toBe(false);
    expect(canOfferCreate('x'.repeat(200))).toBe(true);
  });
});

/**
 * The footer is three states rather than a boolean plus a message, so the
 * caller cannot render the offer and the excuse at once. Creating an exercise
 * is a POST with a server-assigned id and no idempotency key, so unlike
 * logging a set it cannot be safely queued offline - hence an explanation
 * rather than a tappable button that would fail.
 */
describe('createFooterState', () => {
  it('is hidden while the search is too short to name anything', () => {
    expect(createFooterState('', true)).toBe('hidden');
    expect(createFooterState('p', true)).toBe('hidden');
  });

  it('is hidden when offline too, since there is still nothing to create', () => {
    expect(createFooterState('p', false)).toBe('hidden');
  });

  it('offers the create when there is a name and a connection', () => {
    expect(createFooterState('Pec Deck', true)).toBe('offer');
  });

  it('still offers, with a warning, when the connection looks gone', () => {
    // Never 'hidden': a connectivity flag may warn but must not disable. The
    // device proved why - NetInfo reported a working connection as
    // unreachable, and hiding the row made creating an exercise impossible
    // with no way to override it.
    expect(createFooterState('Pec Deck', false)).toBe('offerWithWarning');
  });

  it('never offers a name the backend would reject, even online', () => {
    expect(createFooterState('x'.repeat(201), true)).toBe('hidden');
  });

  it('agrees with canOfferCreate about what counts as nameable', () => {
    // The two must not drift: the footer's visibility is canOfferCreate's
    // answer, and only the online/offline split belongs to this function.
    for (const search of [
      '',
      ' ',
      'p',
      'pe',
      ' Pec Deck ',
      'x'.repeat(200),
      'x'.repeat(201),
    ]) {
      const nameable = canOfferCreate(search);
      expect(createFooterState(search, true) === 'hidden').toBe(!nameable);
      expect(createFooterState(search, false) === 'hidden').toBe(!nameable);
    }
  });
});
