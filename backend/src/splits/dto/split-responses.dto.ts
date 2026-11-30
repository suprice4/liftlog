import { ApiProperty } from '@nestjs/swagger';
import { Equipment, MuscleGroup } from '../../generated/prisma/enums';

/**
 * The exercise as it appears inside a split day: enough to render the row
 * mid-workout without a second request, and no owner id (see
 * `toSplitDayExerciseView`).
 */
export class PlanExerciseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Barbell Bench Press' })
  name!: string;

  @ApiProperty({ enum: MuscleGroup, example: MuscleGroup.CHEST })
  muscleGroup!: MuscleGroup;

  @ApiProperty({ enum: Equipment, example: Equipment.BARBELL })
  equipment!: Equipment;

  @ApiProperty({
    example: false,
    description:
      'False for a default-library exercise, true for one this user created.',
  })
  isCustom!: boolean;
}

export class SplitDayExerciseResponseDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'The entry id - the id of this exercise *on this day*, which is what the PATCH, DELETE and reorder endpoints take. Stable across edits.',
  })
  id!: string;

  @ApiProperty({
    example: 0,
    description:
      '0-based position within the day, assigned by the server. Entries are always returned in this order.',
  })
  orderIndex!: number;

  @ApiProperty({ example: 3 })
  targetSets!: number;

  @ApiProperty({ example: 8 })
  targetRepsMin!: number;

  @ApiProperty({
    example: 12,
    description: 'Equal to targetRepsMin when the target is a fixed number.',
  })
  targetRepsMax!: number;

  @ApiProperty({ type: PlanExerciseDto })
  exercise!: PlanExerciseDto;
}

export class SplitDayResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Push' })
  name!: string;

  @ApiProperty({ example: 0, description: '0-based position in the split.' })
  orderIndex!: number;

  @ApiProperty({ type: [SplitDayExerciseResponseDto] })
  exercises!: SplitDayExerciseResponseDto[];
}

export class SplitDetailResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'PPL' })
  name!: string;

  @ApiProperty({
    type: [SplitDayResponseDto],
    description: 'Days in order, each with its exercises in order.',
  })
  days!: SplitDayResponseDto[];

  @ApiProperty({ example: '2026-11-30T12:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-11-30T12:00:00.000Z' })
  updatedAt!: Date;
}

export class SplitSummaryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'PPL' })
  name!: string;

  @ApiProperty({
    example: 3,
    description:
      'Number of days in the split. The list endpoint returns this instead of the tree, so one response stays small.',
  })
  dayCount!: number;

  @ApiProperty({ example: '2026-11-30T12:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-11-30T12:00:00.000Z' })
  updatedAt!: Date;
}
