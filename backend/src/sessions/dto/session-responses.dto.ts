import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Equipment, MuscleGroup } from '../../generated/prisma/enums';
import { SplitDayExerciseResponseDto } from '../../splits/dto/split-responses.dto';

/**
 * Response shapes for Swagger. They mirror the `*View` interfaces in
 * `session-select.ts`: the interfaces are what the service is type-checked
 * against, these classes are what the docs are generated from.
 *
 * Every weight in here is kilograms.
 */
export class SessionExerciseInfoDto {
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
    description: 'True for an exercise this user created.',
  })
  isCustom!: boolean;
}

export class SessionSetResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    example: 1,
    description:
      '1-based position within this exercise in this session, assigned by the server. Contiguous: deleting a set renumbers the ones above it.',
  })
  setNumber!: number;

  @ApiProperty({ example: 62.5, description: 'Kilograms. 0 means bodyweight.' })
  weight!: number;

  @ApiProperty({ example: 8 })
  reps!: number;

  @ApiProperty({ type: Number, example: 8.5, nullable: true })
  rpe!: number | null;

  @ApiProperty({
    example: false,
    description: 'Excluded from totalVolumeKg and workingSetCount.',
  })
  isWarmup!: boolean;
}

export class SessionExerciseResponseDto {
  @ApiProperty({ type: SessionExerciseInfoDto })
  exercise!: SessionExerciseInfoDto;

  @ApiProperty({
    type: [SessionSetResponseDto],
    description: 'In setNumber order.',
  })
  sets!: SessionSetResponseDto[];
}

export class SessionSummaryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '2026-11-30T17:00:00.000Z' })
  startedAt!: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-30T18:05:00.000Z',
    nullable: true,
    description: 'Null while the session is still in progress.',
  })
  endedAt!: Date | null;

  @ApiProperty({
    type: Number,
    example: 3900,
    nullable: true,
    description: 'Null while the session is still in progress.',
  })
  durationSeconds!: number | null;

  @ApiProperty({
    type: String,
    example: 'PPL',
    nullable: true,
    description:
      'Snapshot of the split name at the time the session started - not a live lookup, so it survives the split being renamed or deleted. Null for a freestyle session.',
  })
  splitName!: string | null;

  @ApiProperty({ type: String, example: 'Push', nullable: true })
  splitDayName!: string | null;

  @ApiProperty({
    example: 3,
    description: 'Distinct exercises logged, warm-ups included.',
  })
  exerciseCount!: number;

  @ApiProperty({ example: 11, description: 'Non-warm-up sets.' })
  workingSetCount!: number;

  @ApiProperty({
    example: 4120.5,
    description:
      'Sum of weight x reps over non-warm-up sets, in kilograms, rounded to 2 decimals.',
  })
  totalVolumeKg!: number;
}

export class SessionDetailResponseDto extends SessionSummaryResponseDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The split day this session came from, or null - either because it was freestyle or because that day has since been deleted. splitDayName survives either way.',
  })
  splitDayId!: string | null;

  @ApiProperty({ type: String, example: 'Bench moved well.', nullable: true })
  notes!: string | null;

  @ApiProperty({
    type: [SessionExerciseResponseDto],
    description:
      'One entry per exercise, in the order the user first logged a set for it.',
  })
  exercises!: SessionExerciseResponseDto[];

  @ApiPropertyOptional({
    type: [SplitDayExerciseResponseDto],
    description:
      "The split day's planned exercises and targets. Present only while the session is active **and** its split day still exists, so the app can show what is left to do. Absent otherwise.",
  })
  plan?: SplitDayExerciseResponseDto[];
}

export class ActiveSessionResponseDto {
  @ApiProperty({
    type: SessionDetailResponseDto,
    nullable: true,
    description: 'Null when the user has no session in progress.',
  })
  session!: SessionDetailResponseDto | null;
}

export class SessionPageResponseDto {
  @ApiProperty({ type: [SessionSummaryResponseDto] })
  items!: SessionSummaryResponseDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Pass as `cursor` to fetch the next page. Null on the last page.',
  })
  nextCursor!: string | null;
}
