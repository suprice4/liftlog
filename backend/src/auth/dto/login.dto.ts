import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'lifter@example.com' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /**
   * Intentionally looser than RegisterDto: the rules for a *good* password
   * belong at registration. Rejecting a login for being 7 characters would
   * leak that the stored password is longer, and would lock out anyone whose
   * password predates a rule change.
   */
  @ApiProperty({ example: 'correct horse battery staple' })
  @IsString()
  @MaxLength(72)
  password!: string;
}
