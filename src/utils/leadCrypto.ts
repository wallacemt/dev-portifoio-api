import { env } from "../env";
import { Exception } from "./exception";
import { FieldCrypto } from "./fieldCrypto";

let instance: FieldCrypto | null = null;

export function isLeadCryptoConfigured(): boolean {
  return Boolean(env.LEAD_ENCRYPTION_KEYS && env.LEAD_HMAC_KEY);
}

/** Keyring do ambiente. Sem chaves → 503: um lead nunca é gravado em claro. */
export function leadCrypto(): FieldCrypto {
  if (instance) return instance;
  if (!(env.LEAD_ENCRYPTION_KEYS && env.LEAD_HMAC_KEY)) throw new Exception("unavailable", 503);
  instance = new FieldCrypto({
    keys: env.LEAD_ENCRYPTION_KEYS,
    currentKeyId: env.LEAD_ENCRYPTION_KEY_ID,
    hmacKey: env.LEAD_HMAC_KEY,
  });
  return instance;
}
