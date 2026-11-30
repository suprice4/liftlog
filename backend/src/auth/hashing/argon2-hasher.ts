import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { PasswordHasher } from './password-hasher';

@Injectable()
export class Argon2Hasher extends PasswordHasher {
  /**
   * argon2id with the library defaults (64 MiB, 3 passes, 4 lanes), which
   * follow the OWASP recommendation. The salt and every parameter are
   * encoded into the returned string, so verify() needs no stored config
   * and raising the cost later does not invalidate existing hashes.
   */
  async hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // A malformed or truncated hash in the database should read as "wrong
      // password", not crash the login endpoint with a 500.
      return false;
    }
  }
}
