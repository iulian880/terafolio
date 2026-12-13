import { TOTP, Secret } from 'otpauth';
export function totpNow(secret: string, offset = 0) {
  return new TOTP({ secret: Secret.fromBase32(secret) }).generate({
    timestamp: Date.now() + offset * 30000,
  });
}
