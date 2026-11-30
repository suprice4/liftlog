import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'lifter@example.com', maxLength: 254 })
  // Normalize before validating, so " Lifter@Example.com " is accepted
  // rather than failing @IsEmail on the surrounding whitespace.
  // UsersService normalizes again: this DTO only guards the HTTP edge.
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    description:
      'Capped at 72 bytes so the hashing wrapper can fall back to bcrypt, which silently truncates beyond that.',
    example: 'correct horse battery staple',
    minLength: 8,
    maxLength: 72,
  })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @ApiPropertyOptional({ example: 'Prince', maxLength: 50 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(50)
  name?: string;
}
