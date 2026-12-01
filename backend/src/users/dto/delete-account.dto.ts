import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DeleteAccountDto {
  /**
   * Re-typing the password is the confirmation step. A valid token alone is
   * not enough: a borrowed or stolen phone should not be able to erase every
   * workout the owner has ever logged.
   *
   * Validation is deliberately as loose as LoginDto's, and for the same
   * reason: the rules for a *good* password belong at registration, and
   * rejecting an 8-character password here would lock out anyone whose
   * password predates a rule change.
   */
  @ApiProperty({
    example: 'correct horse battery staple',
    description: 'The account password, re-typed to confirm.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(72)
  password!: string;
}
