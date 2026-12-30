export const TEMPORARY_USERNAME_PREFIX = '~new-';

export function temporaryUsername() {
  return TEMPORARY_USERNAME_PREFIX + crypto.randomUUID();
}

export function isTemporaryUsername(username: string) {
  return username.startsWith(TEMPORARY_USERNAME_PREFIX);
}
