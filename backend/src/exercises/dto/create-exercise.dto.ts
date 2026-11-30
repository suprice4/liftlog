import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsString, Length } from 'class-validator';
import { Equipment, MuscleGroup } from '../../generated/prisma/enums';

export class CreateExerciseDto {
  /**
   * Trimmed before validation, so "  Pec Deck  " is a valid 9-character name
   * rather than a 13-character one, and `@Length` measures what will actually
   * be stored. 60 is comfortably longer than any real lift name and short
   * enough to render on a 375pt iPhone X screen.
   */
  @ApiProperty({ example: 'Pec Deck', minLength: 2, maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 60)
  name!: string;

  @ApiProperty({ enum: MuscleGroup, example: MuscleGroup.CHEST })
  @IsEnum(MuscleGroup)
  muscleGroup!: MuscleGroup;

  @ApiProperty({ enum: Equipment, example: Equipment.MACHINE })
  @IsEnum(Equipment)
  equipment!: Equipment;
}
