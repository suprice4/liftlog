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

export const DEFAULT_SESSION_PAGE_SIZE = 20;
export const MAX_SESSION_PAGE_SIZE = 50;

/**
 * Workout history is the one list in this app that genuinely grows without
 * bound - a user who lifts four times a week has 200 sessions a year - so it
 * is paginated, per CLAUDE.md. Cursor, not offset: see docs/LEARNING.md.
 */
export class ListSessionsQueryDto {
  @ApiPropertyOptional({
    example: 20,
    default: DEFAULT_SESSION_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_SESSION_PAGE_SIZE,
  })
  @IsOptional()
  // Query strings are always strings; this turns "20" into 20 so @IsInt can
  // judge it. The global ValidationPipe has transform: true, but it does not
  // guess the target type without this.
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_SESSION_PAGE_SIZE)
  limit?: number;

  @ApiPropertyOptional({
    description:
      'The `nextCursor` from the previous page. Opaque - do not parse or construct it. A malformed cursor is a 400.',
  })
  @IsOptional()
  @IsString()
  // Bounded like every other string input. A valid cursor is ~60 characters;
  // 200 leaves room for the key to change without breaking old clients.
  @MaxLength(200)
  cursor?: string;
}
