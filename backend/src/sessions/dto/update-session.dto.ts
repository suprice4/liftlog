import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const MAX_NOTES_LENGTH = 500;

/**
 * Notes only. `startedAt` and `endedAt` are the server's - the first is set
 * on create, the second by `POST /sessions/:id/finish` - so a client cannot
 * invent a workout at a time it did not happen.
 */
export class UpdateSessionDto {
  @ApiPropertyOptional({
    example: 'Felt strong. Bench moved well, left shoulder a bit cranky.',
    maxLength: MAX_NOTES_LENGTH,
    description:
      'Free-text notes for the whole session. Editable after it is finished. Send an empty string to clear them.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_NOTES_LENGTH)
  notes?: string;
}
