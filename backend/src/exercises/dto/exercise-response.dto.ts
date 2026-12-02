import { ApiProperty } from '@nestjs/swagger';
import { Equipment, MuscleGroup } from '../../generated/prisma/enums';

export class ExerciseResponseDto {
  @ApiProperty({ example: 'df6be43e-0486-4224-9509-e2584011948f' })
  id!: string;

  @ApiProperty({ example: 'Barbell Bench Press' })
  name!: string;

  @ApiProperty({ enum: MuscleGroup, example: MuscleGroup.CHEST })
  muscleGroup!: MuscleGroup;

  @ApiProperty({ enum: Equipment, example: Equipment.BARBELL })
  equipment!: Equipment;

  @ApiProperty({
    example: false,
    description:
      'False for a default-library exercise (read-only for everyone), true for one this user created.',
  })
  isCustom!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description:
      'Set when the exercise was retired but kept because workout history references it. Archived exercises are hidden from the list and still readable by id.',
  })
  archivedAt!: Date | null;

  @ApiProperty({ example: '2026-11-30T12:00:00.000Z' })
  createdAt!: Date;
}
