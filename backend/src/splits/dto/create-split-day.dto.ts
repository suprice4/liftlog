import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class CreateSplitDayDto {
  @ApiProperty({
    example: 'Push A',
    minLength: 1,
    maxLength: 30,
    description:
      'Trimmed before validation, so the length bound measures what is stored. 30 characters fits a day tab on a 375pt iPhone X screen.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 30)
  name!: string;
}
