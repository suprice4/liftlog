import type { components } from './schema';

/**
 * Friendly aliases for the generated schema types, so screens import `User`
 * rather than `components['schemas']['UserResponseDto']`. Nothing is redefined
 * here: these are the generated types, renamed. If the backend changes a
 * field, the error surfaces at the usage site, which is the whole point of
 * generating them.
 */
export type User = components['schemas']['UserResponseDto'];
export type AuthResponse = components['schemas']['AuthResponseDto'];
export type Exercise = components['schemas']['ExerciseResponseDto'];
export type MuscleGroup = Exercise['muscleGroup'];
export type Equipment = Exercise['equipment'];

export type SplitSummary = components['schemas']['SplitSummaryResponseDto'];
export type SplitDetail = components['schemas']['SplitDetailResponseDto'];
export type SplitDay = components['schemas']['SplitDayResponseDto'];
/**
 * One exercise *on one day*. `id` is the entry id, not the exercise id - that
 * distinction is the whole reason past sessions keep working when a plan is
 * edited, so the alias name says "entry".
 */
export type SplitDayEntry =
  components['schemas']['SplitDayExerciseResponseDto'];
export type CreateSplitBody = components['schemas']['CreateSplitDto'];
export type CreateSplitDayEntry =
  components['schemas']['CreateSplitDayExerciseDto'];
export type UpdateEntryBody =
  components['schemas']['UpdateSplitDayExerciseDto'];
export type CreateExerciseBody = components['schemas']['CreateExerciseDto'];
