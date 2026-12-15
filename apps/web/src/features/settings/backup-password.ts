export type BackupPasswordStrength = 'slaba' | 'acceptabila' | 'buna';

/** How many of: lowercase, uppercase, digits, anything else (symbols, spaces, diacritics). */
function variety(password: string): number {
  return [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length;
}

/**
 * A rough, local-only grade shown under the backup password. Length matters most: from 16
 * characters any password is good; from 10, three kinds of characters make it good.
 */
export function backupPasswordStrength(password: string): BackupPasswordStrength {
  const length = [...password].length;
  if (length < 10) return 'slaba';
  if (length >= 16 || variety(password) >= 3) return 'buna';
  return 'acceptabila';
}
