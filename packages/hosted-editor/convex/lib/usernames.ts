// Passkey accounts are made before the person picks a username, so they start
// with a temporary one that they replace once signed in.

/** Starts every temporary username. Nobody can choose a name like it. */
export const TEMPORARY_USERNAME_PREFIX = '~new-';

/** A fresh temporary username, for a new passkey account. */
export function temporaryUsername() {
  return TEMPORARY_USERNAME_PREFIX + crypto.randomUUID();
}

export function isTemporaryUsername(username: string) {
  return username.startsWith(TEMPORARY_USERNAME_PREFIX);
}
