import { ApiProperty } from '@nestjs/swagger';

/** The only user shape the API returns. Note the absence of passwordHash. */
export class UserResponseDto {
  @ApiProperty({ example: '3f1b9c4e-2a7d-4f8b-9c1e-5d6a7b8c9d0e' })
  id!: string;

  @ApiProperty({ example: 'lifter@example.com' })
  email!: string;

  @ApiProperty({ example: 'Prince', nullable: true, type: String })
  name!: string | null;

  @ApiProperty({ example: '2026-11-30T14:32:00.000Z' })
  createdAt!: Date;
}
