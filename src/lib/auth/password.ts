/** Shared password policy & readable generator for driver accounts. */
export function validateDriverPassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (!/\d/.test(password)) {
    return 'Password must contain at least one number.';
  }
  return null;
}

const EASY_WORDS = ['Riyadh', 'Makkah', 'Madina', 'Driver', 'Jeddah', 'Sahara', 'Taif', 'Safar'];

/** Generates an easy-to-read 10-character password (e.g. Makkah4829) using crypto RNG. */
export function generateEasyDriverPassword(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  const word = EASY_WORDS[bytes[0] % EASY_WORDS.length];
  const digits = String(1000 + (bytes[1] % 9000));
  return `${word}${digits}`;
}
