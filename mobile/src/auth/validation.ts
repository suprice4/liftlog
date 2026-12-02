/**
 * Client-side form rules, mirroring the backend DTOs.
 *
 * The point is a fast, inline answer - not security. The server validates
 * everything again and is the only thing that decides; these rules exist so a
 * typo does not cost a round trip to Singapore and back. Every limit here is
 * taken from the matching class-validator decorator, so when one moves, both
 * move.
 *
 * From RegisterDto / LoginDto / DeleteAccountDto in the backend:
 *   email    @IsEmail @MaxLength(254), lower-cased and trimmed
 *   password @MinLength(8) @MaxLength(72) on register; only @MaxLength(72) on
 *            login, on purpose - rejecting a short password at login would
 *            leak how long the stored one is
 *   name     optional, trimmed, @MaxLength(50)
 */

export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;
export const NAME_MAX_LENGTH = 50;

/**
 * Not RFC 5322 - that regex is a famous monster and still wrong. This checks
 * the one thing worth checking before a round trip: something, an @, something
 * with a dot in it, and no spaces. `@IsEmail` on the server is the real gate.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the server will be sent: trimmed and lower-cased, as the DTO does. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Optional name: trimmed, and omitted entirely when empty. */
export function normalizeName(raw: string): string | undefined {
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function validateEmail(raw: string): string | null {
  const email = normalizeEmail(raw);
  if (email.length === 0) return 'Enter your email address.';
  if (email.length > EMAIL_MAX_LENGTH) {
    return `That email is too long (max ${EMAIL_MAX_LENGTH} characters).`;
  }
  if (!EMAIL_PATTERN.test(email))
    return 'That does not look like an email address.';
  return null;
}

/** Register: the full strength rules. */
export function validateNewPassword(raw: string): string | null {
  if (raw.length === 0) return 'Choose a password.';
  if (raw.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (raw.length > PASSWORD_MAX_LENGTH) {
    return `Use at most ${PASSWORD_MAX_LENGTH} characters.`;
  }
  return null;
}

/**
 * Login, and the delete-account confirmation: presence and the hard cap only.
 * Matching the server's looser rule matters - a password set before a rule
 * change must still be typeable.
 */
export function validateExistingPassword(raw: string): string | null {
  if (raw.length === 0) return 'Enter your password.';
  if (raw.length > PASSWORD_MAX_LENGTH) {
    return `Use at most ${PASSWORD_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateName(raw: string): string | null {
  if (raw.trim().length > NAME_MAX_LENGTH) {
    return `That name is too long (max ${NAME_MAX_LENGTH} characters).`;
  }
  return null;
}

/** One error per field, or null per field when it is fine. */
export interface LoginFormErrors {
  email: string | null;
  password: string | null;
}

export interface RegisterFormErrors extends LoginFormErrors {
  name: string | null;
}

export function validateLoginForm(values: {
  email: string;
  password: string;
}): LoginFormErrors {
  return {
    email: validateEmail(values.email),
    password: validateExistingPassword(values.password),
  };
}

export function validateRegisterForm(values: {
  email: string;
  password: string;
  name: string;
}): RegisterFormErrors {
  return {
    email: validateEmail(values.email),
    password: validateNewPassword(values.password),
    name: validateName(values.name),
  };
}

/** True when nothing in the form object is an error message. */
export function isFormValid<T extends { [K in keyof T]: string | null }>(
  errors: T,
): boolean {
  return Object.values(errors).every((message) => message === null);
}
