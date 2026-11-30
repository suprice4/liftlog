import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class CreateSessionDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      "The split day this workout follows. Optional: leaving it out starts a freestyle session, which is a normal thing to do. When given, it must be a day of one of this user's own splits - anything else is a 404 - and the split and day names are snapshotted onto the session so history survives the plan being edited or deleted.",
  })
  @IsOptional()
  @IsUUID()
  splitDayId?: string;
}
