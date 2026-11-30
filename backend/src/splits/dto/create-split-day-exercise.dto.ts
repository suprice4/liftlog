import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';
import { AtLeast } from '../validation/at-least.decorator';

/**
 * Note what is *not* here: `orderIndex`. The server owns ordering - a new
 * entry is appended at max + 1 - so a client cannot send a position, which
 * means it cannot send a duplicate or out-of-range one either.
 */
export class CreateSplitDayExerciseDto {
  @ApiProperty({
    format: 'uuid',
    description:
      "Must be an exercise this user can see (the default library or one of their own) and not archived. Anything else is a 404, including another user's exercise.",
  })
  @IsUUID()
  exerciseId!: string;

  @ApiProperty({
    example: 3,
    minimum: 1,
    maximum: 10,
    description: 'Planned number of sets.',
  })
  @IsInt()
  @Min(1)
  @Max(10)
  targetSets!: number;

  @ApiProperty({
    example: 8,
    minimum: 1,
    maximum: 100,
    description:
      'Bottom of the planned rep range. Set equal to targetRepsMax for a fixed target.',
  })
  @IsInt()
  @Min(1)
  @Max(100)
  targetRepsMin!: number;

  @ApiProperty({
    example: 12,
    minimum: 1,
    maximum: 100,
    description: 'Top of the planned rep range. Must be >= targetRepsMin.',
  })
  @IsInt()
  @Min(1)
  @Max(100)
  @AtLeast('targetRepsMin')
  targetRepsMax!: number;
}
