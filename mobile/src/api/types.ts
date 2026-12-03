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

export type SessionDetail = components['schemas']['SessionDetailResponseDto'];
export type SessionSummary = components['schemas']['SessionSummaryResponseDto'];
export type SessionPage = components['schemas']['SessionPageResponseDto'];
export type SessionSet = components['schemas']['SessionSetResponseDto'];
export type SessionExerciseInfo =
  components['schemas']['SessionExerciseInfoDto'];
export type CreateSetBody = components['schemas']['CreateSetDto'];
export type UpdateSetBody = components['schemas']['UpdateSetDto'];
/**
 * 1-10 in 0.5 steps, as the backend's enum. Taken from the DTO rather than
 * written out, so the app cannot drift from the server's allowed values.
 */
export type Rpe = NonNullable<CreateSetBody['rpe']>;
export type LastPerformance = NonNullable<
  components['schemas']['LastPerformanceItemDto']['lastPerformance']
>;
export type LastPerformanceSet = components['schemas']['LastPerformanceSetDto'];
export type ExerciseHistoryPage =
  components['schemas']['ExerciseHistoryPageDto'];
export type ExerciseHistoryEntry =
  components['schemas']['ExerciseHistoryEntryDto'];
