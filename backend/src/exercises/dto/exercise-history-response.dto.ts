import { ApiProperty } from '@nestjs/swagger';
import {
  LastPerformanceSetDto,
  TopSetDto,
} from './last-performance-response.dto';

/**
 * Swagger shapes for `GET /exercises/:id/history`.
 *
 * The set and top-set shapes are **reused** from the last-performance DTOs
 * rather than copied. They are the same thing - one set of one exercise in
 * one session - and sharing them means the generated client has one type for
 * it, so a formatter written for "last time" renders a history row too.
 *
 * Weights are kilograms. Every `nullable: true` here carries an explicit
 * `type:`, without which @nestjs/swagger emits `type: object` and the
 * generated client gets `Record<string, never> | null` (see the Task 9a note
 * in CLAUDE.md).
 */
export class ExerciseHistoryEntryDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty({ example: '2026-11-28T17:00:00.000Z' })
  startedAt!: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-28T18:12:00.000Z',
    nullable: true,
    description:
      'Always set in practice: this endpoint only returns finished sessions. Nullable because the column is.',
  })
  endedAt!: Date | null;

  @ApiProperty({
    type: String,
    example: 'PPL',
    nullable: true,
    description:
      'Snapshot taken when that session started, so it still reads correctly after the split has been renamed or deleted. Null for a freestyle session.',
  })
  splitName!: string | null;

  @ApiProperty({
    type: String,
    example: 'Push',
    nullable: true,
    description: 'Snapshot, as above. Null for a freestyle session.',
  })
  splitDayName!: string | null;

  @ApiProperty({
    type: [LastPerformanceSetDto],
    description:
      'Every set of this exercise in that session, in setNumber order, warm-ups included and flagged.',
  })
  sets!: LastPerformanceSetDto[];

  @ApiProperty({
    type: TopSetDto,
    description: 'The heaviest working set, ties broken on more reps.',
  })
  topSet!: TopSetDto;

  @ApiProperty({
    example: 3,
    description: 'Working sets of this exercise in that session.',
  })
  workingSetCount!: number;

  @ApiProperty({
    example: 1920,
    description:
      'Sum of weight x reps over the working sets of **this exercise only**, in kilograms. One of the two series the Phase 2 progress charts will plot.',
  })
  volumeKg!: number;
}

export class ExerciseHistoryPageDto {
  @ApiProperty({
    type: [ExerciseHistoryEntryDto],
    description: 'Newest first.',
  })
  items!: ExerciseHistoryEntryDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Pass as `cursor` for the next page. Null on the last page. Same format as `GET /sessions`.',
  })
  nextCursor!: string | null;
}
