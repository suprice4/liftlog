import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsUUID,
} from 'class-validator';

/**
 * Batch size cap. The active-workout screen asks about the exercises on one
 * split day, and a day holds at most 20 (enforced in SplitsService), so 20 is
 * the real worst case rather than a guess. It also bounds the second query:
 * 20 pairs x 20 sets per exercise per session = 400 rows.
 */
export const MAX_LAST_PERFORMANCE_IDS = 20;

export class LastPerformanceQueryDto {
  @ApiProperty({
    type: String,
    example:
      'df6be43e-0486-4224-9509-e2584011948f,0f8e2a71-2b8c-4f0f-9f1e-6b1d0d4d1a21',
    description: `Comma-separated exercise ids, 1-${MAX_LAST_PERFORMANCE_IDS} of them, no duplicates. Every id must be visible to the caller (the default library or one of their own); archived ones are allowed, because that is exactly what a history screen needs. Any other id is a 404.`,
  })
  // Query strings are strings: the parameter arrives as
  // "uuid,uuid" (or as an array if it is repeated), and this turns either
  // into the string[] the validators below then check. Empty segments are
  // dropped so a trailing comma is not a "not a UUID" error.
  @Transform(({ value }: { value: unknown }) => {
    const raw = Array.isArray(value) ? value : [value];
    return raw
      .filter((entry): entry is string => typeof entry === 'string')
      .flatMap((entry) => entry.split(','))
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LAST_PERFORMANCE_IDS)
  // A duplicate is a client bug, and answering it twice would be a silent
  // one: the response is keyed by exercise id, so two entries for the same
  // id are indistinguishable. 400 says so.
  @ArrayUnique()
  @IsUUID('4', { each: true })
  exerciseIds!: string[];
}
