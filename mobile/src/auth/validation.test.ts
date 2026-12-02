import {
  EMAIL_MAX_LENGTH,
  isFormValid,
  normalizeEmail,
  normalizeName,
  PASSWORD_MAX_LENGTH,
  validateEmail,
  validateExistingPassword,
  validateLoginForm,
  validateName,
  validateNewPassword,
  validateRegisterForm,
} from './validation';

describe('normalizeEmail', () => {
  it('matches the DTO transform: trim then lower-case', () => {
    expect(normalizeEmail('  Lifter@Example.COM ')).toBe('lifter@example.com');
  });
});

describe('normalizeName', () => {
  it('omits an empty or whitespace-only name rather than sending ""', () => {
    expect(normalizeName('')).toBeUndefined();
    expect(normalizeName('   ')).toBeUndefined();
    expect(normalizeName('  Prince ')).toBe('Prince');
  });
});

describe('validateEmail', () => {
  it('accepts an ordinary address, including one needing normalizing', () => {
    expect(validateEmail('lifter@example.com')).toBeNull();
    expect(validateEmail('  Lifter@Example.com  ')).toBeNull();
  });

  it('rejects an empty address', () => {
    expect(validateEmail('')).toBe('Enter your email address.');
    expect(validateEmail('   ')).toBe('Enter your email address.');
  });

  it('rejects something that is not an address', () => {
    expect(validateEmail('lifter')).not.toBeNull();
    expect(validateEmail('lifter@example')).not.toBeNull();
    expect(validateEmail('lifter @example.com')).not.toBeNull();
    expect(validateEmail('@example.com')).not.toBeNull();
  });

  it('enforces the DTO MaxLength(254)', () => {
    const local = 'a'.repeat(EMAIL_MAX_LENGTH);
    expect(validateEmail(`${local}@example.com`)).toContain('too long');
  });
});

describe('validateNewPassword', () => {
  it('mirrors MinLength(8) / MaxLength(72)', () => {
    expect(validateNewPassword('correct horse')).toBeNull();
    expect(validateNewPassword('12345678')).toBeNull();
    expect(validateNewPassword('1234567')).toBe('Use at least 8 characters.');
    expect(validateNewPassword('')).toBe('Choose a password.');
    expect(validateNewPassword('x'.repeat(PASSWORD_MAX_LENGTH))).toBeNull();
    expect(validateNewPassword('x'.repeat(PASSWORD_MAX_LENGTH + 1))).toBe(
      'Use at most 72 characters.',
    );
  });
});

describe('validateExistingPassword', () => {
  it('does not apply the minimum length, matching LoginDto', () => {
    // Deliberately looser than registration: rejecting a 7-character login
    // would leak how long the stored password is, and would lock out anyone
    // whose password predates the rule.
    expect(validateExistingPassword('short')).toBeNull();
    expect(validateExistingPassword('')).toBe('Enter your password.');
    expect(validateExistingPassword('x'.repeat(PASSWORD_MAX_LENGTH + 1))).toBe(
      'Use at most 72 characters.',
    );
  });
});

describe('validateName', () => {
  it('allows empty, and enforces MaxLength(50) on the trimmed value', () => {
    expect(validateName('')).toBeNull();
    expect(validateName('  ')).toBeNull();
    expect(validateName('x'.repeat(50))).toBeNull();
    expect(validateName(`  ${'x'.repeat(50)}  `)).toBeNull();
    expect(validateName('x'.repeat(51))).toContain('too long');
  });
});

describe('form validators', () => {
  it('reports one error per field for a login form', () => {
    expect(validateLoginForm({ email: '', password: '' })).toEqual({
      email: 'Enter your email address.',
      password: 'Enter your password.',
    });
    expect(
      validateLoginForm({ email: 'a@b.co', password: 'whatever' }),
    ).toEqual({ email: null, password: null });
  });

  it('reports one error per field for a register form', () => {
    expect(
      validateRegisterForm({ email: 'a@b.co', password: 'short', name: '' }),
    ).toEqual({
      email: null,
      password: 'Use at least 8 characters.',
      name: null,
    });
  });
});

describe('isFormValid', () => {
  it('is true only when every field is null', () => {
    expect(isFormValid({ email: null, password: null })).toBe(true);
    expect(isFormValid({ email: null, password: 'nope' })).toBe(false);
  });
});
