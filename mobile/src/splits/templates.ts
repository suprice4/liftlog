import type { CreateSplitBody, Exercise } from '@/api/types';

/**
 * The starter splits, defined by exercise *name*.
 *
 * Naming rather than id-ing the exercises is the important decision. The ids
 * of the 35 default lifts are hardcoded UUIDs in the backend's seed, so they
 * could have been pasted in here - and then the app would carry a second copy
 * of the backend's primary keys, which would silently rot the first time a
 * seed entry was replaced, and would be flatly wrong for anyone whose database
 * was seeded differently. Names are the stable, human-checkable contract, and
 * resolving them at run time against `GET /exercises` means a template can
 * only ever reference something the user can actually see.
 *
 * Targets follow the usual strength/hypertrophy split: compounds get fewer
 * reps and more load (3 × 5–8), accessories and isolation work get more
 * (3 × 10–15). They are a starting point to edit, not a prescription.
 */

export interface TemplateEntry {
  /** Must match a default exercise name, case-insensitively. */
  name: string;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
}

export interface TemplateDay {
  name: string;
  exercises: readonly TemplateEntry[];
}

export interface SplitTemplate {
  /** Stable key for the route param and the list; never shown. */
  id: string;
  name: string;
  /** One line under the name in the picker. */
  summary: string;
  days: readonly TemplateDay[];
}

const compound = (name: string, sets = 3): TemplateEntry => ({
  name,
  targetSets: sets,
  targetRepsMin: 5,
  targetRepsMax: 8,
});

const accessory = (name: string, sets = 3): TemplateEntry => ({
  name,
  targetSets: sets,
  targetRepsMin: 8,
  targetRepsMax: 12,
});

const isolation = (name: string, sets = 3): TemplateEntry => ({
  name,
  targetSets: sets,
  targetRepsMin: 10,
  targetRepsMax: 15,
});

export const SPLIT_TEMPLATES: readonly SplitTemplate[] = [
  {
    id: 'ppl',
    name: 'PPL',
    summary: 'Push / Pull / Legs — 3 days, the classic rotation',
    days: [
      {
        name: 'Push',
        exercises: [
          compound('Barbell Bench Press'),
          compound('Overhead Press'),
          accessory('Incline Dumbbell Press'),
          isolation('Lateral Raise'),
          isolation('Tricep Pushdown'),
        ],
      },
      {
        name: 'Pull',
        exercises: [
          compound('Deadlift'),
          compound('Barbell Row'),
          accessory('Lat Pulldown'),
          accessory('Seated Cable Row'),
          isolation('Face Pull'),
          isolation('Barbell Curl'),
        ],
      },
      {
        name: 'Legs',
        exercises: [
          compound('Back Squat'),
          accessory('Romanian Deadlift'),
          accessory('Leg Press'),
          isolation('Lying Leg Curl'),
          isolation('Standing Calf Raise', 4),
          isolation('Hanging Leg Raise'),
        ],
      },
    ],
  },
  {
    id: 'upper-lower',
    name: 'Upper / Lower',
    summary: '2 days, each hit twice a week — good for 4 sessions',
    days: [
      {
        name: 'Upper',
        exercises: [
          compound('Barbell Bench Press'),
          compound('Barbell Row'),
          accessory('Dumbbell Shoulder Press'),
          accessory('Lat Pulldown'),
          isolation('Lateral Raise'),
          isolation('Dumbbell Curl'),
          isolation('Tricep Pushdown'),
        ],
      },
      {
        name: 'Lower',
        exercises: [
          compound('Back Squat'),
          accessory('Romanian Deadlift'),
          accessory('Leg Press'),
          isolation('Lying Leg Curl'),
          isolation('Standing Calf Raise', 4),
          isolation('Cable Crunch'),
        ],
      },
    ],
  },
  {
    id: 'full-body',
    name: 'Full Body',
    summary: '3 days (A / B / C), every session covers everything',
    days: [
      {
        name: 'Full Body A',
        exercises: [
          compound('Back Squat'),
          compound('Barbell Bench Press'),
          accessory('Barbell Row'),
          isolation('Standing Calf Raise'),
        ],
      },
      {
        name: 'Full Body B',
        exercises: [
          compound('Deadlift'),
          compound('Overhead Press'),
          accessory('Lat Pulldown'),
          isolation('Hanging Leg Raise'),
        ],
      },
      {
        name: 'Full Body C',
        exercises: [
          compound('Front Squat'),
          compound('Incline Barbell Bench Press'),
          accessory('Seated Cable Row'),
          isolation('Dumbbell Curl'),
        ],
      },
    ],
  },
];

export interface ResolvedEntry extends TemplateEntry {
  exercise: Exercise;
}

export interface ResolvedDay {
  name: string;
  entries: ResolvedEntry[];
}

export interface ResolvedTemplate {
  days: ResolvedDay[];
  /** Template names with no match in the library, in template order. */
  missing: string[];
  /** Exactly what `POST /splits` will be sent. */
  body: CreateSplitBody;
}

/**
 * Turn a template into a `POST /splits` body by looking every name up in the
 * user's visible exercise list.
 *
 * A name that does not resolve is skipped and reported, never fatal. One
 * missing lift - a seed that shipped a renamed exercise, say - should cost the
 * user that row, not the whole split; they can add it from the picker in ten
 * seconds, and the alternative is a template feature that breaks completely
 * the first time the library changes.
 *
 * Matching is case-insensitive on the trimmed name, and a default-library
 * exercise wins over a custom one with the same name. The backend allows that
 * collision (names are unique per user *across* own + defaults, so a user
 * cannot create "Deadlift" while the default exists - but a custom one created
 * before the default was seeded could), and the template means the canonical
 * lift.
 */
export function resolveTemplate(
  template: SplitTemplate,
  exercises: readonly Exercise[],
): ResolvedTemplate {
  const byName = indexByName(exercises);
  const days: ResolvedDay[] = [];
  const missing: string[] = [];

  for (const day of template.days) {
    const entries: ResolvedEntry[] = [];
    for (const entry of day.exercises) {
      const exercise = byName.get(normaliseName(entry.name));
      if (!exercise) {
        missing.push(entry.name);
        continue;
      }
      entries.push({ ...entry, exercise });
    }
    days.push({ name: day.name, entries });
  }

  return {
    days,
    missing,
    body: {
      name: template.name,
      days: days.map((day) => ({
        name: day.name,
        exercises: day.entries.map((entry) => ({
          exerciseId: entry.exercise.id,
          targetSets: entry.targetSets,
          targetRepsMin: entry.targetRepsMin,
          targetRepsMax: entry.targetRepsMax,
        })),
      })),
    },
  };
}

/** The sentence shown when some names did not resolve. */
export function describeMissing(missing: readonly string[]): string | null {
  if (missing.length === 0) return null;
  const list = missing.join(', ');
  return missing.length === 1
    ? `${list} is not in your exercise library, so it was left out. Add it from the exercise picker.`
    : `These are not in your exercise library, so they were left out: ${list}. Add them from the exercise picker.`;
}

function indexByName(exercises: readonly Exercise[]): Map<string, Exercise> {
  const map = new Map<string, Exercise>();
  for (const exercise of exercises) {
    const key = normaliseName(exercise.name);
    const existing = map.get(key);
    // First one wins, except that a default always beats a custom.
    if (!existing || (existing.isCustom && !exercise.isCustom)) {
      map.set(key, exercise);
    }
  }
  return map;
}

function normaliseName(name: string): string {
  return name.trim().toLowerCase();
}
