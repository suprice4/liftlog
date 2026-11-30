import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import { CreateSplitDayExerciseDto } from './create-split-day-exercise.dto';

/**
 * A day inside the one-shot create. Same fields as `CreateSplitDayDto` plus
 * its exercises; kept as its own class so Swagger shows the nested shape and
 * so the standalone POST body cannot accidentally accept an `exercises` key.
 */
export class CreateSplitDayWithExercisesDto {
  @ApiProperty({ example: 'Push', minLength: 1, maxLength: 30 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 30)
  name!: string;

  @ApiPropertyOptional({
    type: [CreateSplitDayExerciseDto],
    maxItems: 20,
    description:
      'Exercises for this day, in the order they should be performed. Order comes from the array position; orderIndex is assigned by the server.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  // ValidateNested + @Type is the pair that makes a nested DTO actually
  // validated: @Type tells class-transformer which class to instantiate
  // (plain JSON objects carry no type information), and ValidateNested tells
  // class-validator to recurse into it. Without @Type the children stay
  // plain objects and every decorator on them is silently skipped.
  @ValidateNested({ each: true })
  @Type(() => CreateSplitDayExerciseDto)
  exercises?: CreateSplitDayExerciseDto[];
}

export class CreateSplitDto {
  @ApiProperty({
    example: 'PPL',
    minLength: 1,
    maxLength: 40,
    description: 'Trimmed before validation.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 40)
  name!: string;

  /**
   * Optional, and the whole point of this endpoint: building a PPL is one
   * call rather than ten, and the whole tree is written in one transaction,
   * so a rejected exercise on day 3 leaves no half-built split behind.
   */
  @ApiPropertyOptional({
    type: [CreateSplitDayWithExercisesDto],
    maxItems: 14,
    description:
      'Days in order. Omit to create an empty split and add days later.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(14)
  @ValidateNested({ each: true })
  @Type(() => CreateSplitDayWithExercisesDto)
  days?: CreateSplitDayWithExercisesDto[];
}
