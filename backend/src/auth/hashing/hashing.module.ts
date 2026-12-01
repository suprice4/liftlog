import { Module } from '@nestjs/common';
import { Argon2Hasher } from './argon2-hasher';
import { PasswordHasher } from './password-hasher';

/**
 * The one place the PasswordHasher token is bound to an implementation.
 *
 * It used to live inline in AuthModule, which was fine while login was the
 * only thing that verified a password. Account deletion re-verifies the
 * password too, and it belongs in UsersModule - but UsersModule cannot
 * import AuthModule, because AuthModule already imports UsersModule and Nest
 * would report a circular dependency.
 *
 * Pulling the binding into its own leaf module that both sides import is the
 * standard fix. (Spring equivalent: a @Configuration class exposing one
 * PasswordEncoder @Bean, which any @Service can inject without the two
 * services knowing about each other.)
 */
@Module({
  // Swapping argon2 for bcrypt is still a one-line change - this line.
  providers: [{ provide: PasswordHasher, useClass: Argon2Hasher }],
  exports: [PasswordHasher],
})
export class HashingModule {}
