import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export const MAX_WEIGHT_KG = 1000;
export const MAX_REPS = 100;

/**
 * RPE is "reps in reserve" inverted: 10 is failure, 8 is two reps left. It is
 * only ever reported in half points, so the allowed values are an explicit
 * list rather than a range plus a divisibility check - `@IsIn` gives a clear
 * 400 message and Swagger renders the whole set of choices.
 */
export const RPE_VALUES: readonly number[] = Array.from(
  { length: 19 },
  (_, index) => 1 + index * 0.5,
);

export class CreateSetDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: [
      '**Idempotency key.** Optional client-generated UUID v4 for this set.',
      '',
      'Gym Wi-Fi drops responses, not requests: the server can log the set and',
      'the app never hear about it. Without a key the only safe retry is none,',
      'and a retry duplicates the set. With one:',
      '',
      '- unused id -> the set is created with it (**201**);',
      '- same id, byte-identical exerciseId/weight/reps/rpe/isWarmup in this',
      '  same session -> this is a retry: nothing is created and the response',
      '  is **200** with the current session;',
      '- same id, anything else (different numbers, or already used elsewhere)',
      '  -> **409 Set id already used**.',
      '',
      'The key is the row’s own primary key rather than a side table, so the',
      'database enforces the uniqueness and two simultaneous retries cannot both',
      'insert. Same idea as Stripe’s `Idempotency-Key` header, with two',
      'differences: it rides in the body instead of a header (one less thing for',
      'the mobile client to get right), and it has no expiry window, because it',
      'IS the identity of the row rather than a cache entry pointing at one.',
      '',
      'The client generating it is the point: only the client knows that attempt',
      'n+1 is the *same* attempt as n. It also sets up offline sync - the app can',
      'write sets into local SQLite with their final ids and flush them later,',
      'repeatedly, with no reconciliation step.',
    ].join('\n'),
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({
    format: 'uuid',
    description:
      "Must be an exercise this user can see (the default library or one of their own) and not archived; anything else is a 404. It does **not** have to be on the session's split day - adding a lift mid-workout is normal.",
  })
  @IsUUID()
  exerciseId!: string;

  @ApiProperty({
    example: 62.5,
    minimum: 0,
    maximum: MAX_WEIGHT_KG,
    description:
      'Weight in **kilograms**, at most 2 decimal places. 0 is valid and means bodyweight. The API and the database are kg everywhere; a pounds user converts in the app.',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_WEIGHT_KG)
  weight!: number;

  @ApiProperty({
    example: 8,
    minimum: 1,
    maximum: MAX_REPS,
    description: 'Reps completed. A set with 0 reps is not a set.',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_REPS)
  reps!: number;

  @ApiPropertyOptional({
    example: 8.5,
    enum: RPE_VALUES,
    description: 'Rate of perceived exertion, 1-10 in 0.5 steps. Optional.',
  })
  @IsOptional()
  @IsIn(RPE_VALUES)
  rpe?: number;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description:
      'Warm-up sets are logged but excluded from totalVolumeKg and workingSetCount.',
  })
  @IsOptional()
  @IsBoolean()
  isWarmup?: boolean;
}
