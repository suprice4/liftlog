import { ApiProperty } from '@nestjs/swagger';

/**
 * Swagger shapes for the last-performance endpoints. They mirror the
 * interfaces in `last-performance.service.ts`, the same way the session
 * response DTOs mirror `session-select.ts`.
 *
 * Weights are kilograms.
 */
export class LastPerformanceSetDto {
  @ApiProperty({ example: 2, description: '1-based within that session.' })
  setNumber!: number;

  @ApiProperty({ example: 80, description: 'Kilograms. 0 means bodyweight.' })
  weight!: number;

  @ApiProperty({ example: 5 })
  reps!: number;

  @ApiProperty({ type: Number, example: 8.5, nullable: true })
  rpe!: number | null;

  @ApiProperty({
    example: false,
    description:
      'Warm-ups are included so the screen shows the whole session, and flagged so it can dim them. They never count towards topSet.',
  })
  isWarmup!: boolean;
}

export class TopSetDto {
  @ApiProperty({ example: 80 })
  weight!: number;

  @ApiProperty({ example: 5 })
  reps!: number;
}

export class LastPerformanceDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty({ example: '2026-11-28T17:00:00.000Z' })
  startedAt!: Date;

  @ApiProperty({
    type: String,
    example: 'Push',
    nullable: true,
    description:
      'Snapshot taken when that session started, so it still reads correctly after the split has been renamed or deleted. Null for a freestyle session.',
  })
  splitDayName!: string | null;

  @ApiProperty({
    type: [LastPerformanceSetDto],
    description: 'Every set of this exercise in that session, in order.',
  })
  sets!: LastPerformanceSetDto[];

  @ApiProperty({
    type: TopSetDto,
    description:
      'The heaviest **working** set, ties broken on more reps. The headline number for "last time".',
  })
  topSet!: TopSetDto;
}

export class LastPerformanceItemDto {
  @ApiProperty({ format: 'uuid' })
  exerciseId!: string;

  @ApiProperty({
    type: LastPerformanceDto,
    nullable: true,
    description:
      'Null when the user has never completed a non-warm-up set of this exercise in a finished session.',
  })
  lastPerformance!: LastPerformanceDto | null;
}

export class LastPerformancePageDto {
  @ApiProperty({
    type: [LastPerformanceItemDto],
    description:
      'One entry per requested id, in the order they were requested.',
  })
  items!: LastPerformanceItemDto[];
}
