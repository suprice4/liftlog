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
