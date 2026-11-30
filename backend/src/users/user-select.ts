/**
 * The only shape of a user that is allowed out of the API.
 *
 * passwordHash is deliberately absent. Using an explicit Prisma `select`
 * (rather than deleting the field afterwards) means a hash can never be
 * leaked by forgetting a step: it is never fetched in the first place.
 */
export const userSafeSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
} as const;

export interface SafeUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
}

/**
 * Emails are case-insensitive in practice, and a trailing space from a
 * phone keyboard should not create a second account. Normalizing in one
 * place keeps "save" and "look up" in agreement: if they ever disagree, a
 * user can register and then be unable to log in.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
