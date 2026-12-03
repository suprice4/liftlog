import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const DEFAULT_EXERCISE_HISTORY_PAGE_SIZE = 20;
export const MAX_EXERCISE_HISTORY_PAGE_SIZE = 50;

/**
 * One lift's history grows with every workout, so it is paginated on the same
 * cursor as `GET /sessions` - same sort key, same opaque token, same bounds.
 * Keeping the two identical is deliberate: a client can reuse one paging
 * helper for both.
 */
export class ListExerciseHistoryQueryDto {
  @ApiPropertyOptional({
    example: 20,
    default: DEFAULT_EXERCISE_HISTORY_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_EXERCISE_HISTORY_PAGE_SIZE,
  })
  @IsOptional()
  // Query strings are always strings; this turns "20" into 20 so @IsInt can
  // judge it.
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_EXERCISE_HISTORY_PAGE_SIZE)
  limit?: number;

  @ApiPropertyOptional({
    description:
      'The `nextCursor` from the previous page. Opaque - do not parse or construct it. A malformed cursor is a 400.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}
