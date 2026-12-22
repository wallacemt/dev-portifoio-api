import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * Cifragem dos dados pessoais do lead em nível de aplicação (Blueprint-003,
 * ADR-19): AES-256-GCM por campo, com o nome do campo como AAD — um valor
 * cifrado não pode ser movido para outro campo.
 *
 * Formato: v1:<keyId>:<iv>:<tag>:<ciphertext>, tudo em base64url.
 */
const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;

export interface FieldCryptoConfig {
  /** "k1:<base64 32 bytes>[,k2:...]" — todas decifram. */
  keys: string;
  /** Chave usada para cifrar. */
  currentKeyId: string;
  /** base64 de 32 bytes, separada das chaves de cifragem. */
  hmacKey: string;
}

function decodeKey(label: string, value: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.length !== KEY_BYTES) throw new Error(`${label} deve ter ${KEY_BYTES} bytes em base64`);
  return key;
}

export class FieldCrypto {
  private keys = new Map<string, Buffer>();
  private hmacKey: Buffer;
  private currentKey: Buffer;
  readonly currentKeyId: string;

  constructor(config: FieldCryptoConfig) {
    for (const entry of config.keys.split(",")) {
      const separator = entry.indexOf(":");
      const id = entry.slice(0, separator).trim();
      if (separator < 1 || !id) throw new Error("LEAD_ENCRYPTION_KEYS deve seguir o formato k1:<base64>");
      this.keys.set(id, decodeKey(`LEAD_ENCRYPTION_KEYS[${id}]`, entry.slice(separator + 1).trim()));
    }
    const current = this.keys.get(config.currentKeyId);
    if (!current) throw new Error(`LEAD_ENCRYPTION_KEY_ID "${config.currentKeyId}" não existe em LEAD_ENCRYPTION_KEYS`);
    this.currentKey = current;
    this.currentKeyId = config.currentKeyId;
    this.hmacKey = decodeKey("LEAD_HMAC_KEY", config.hmacKey);
  }

  encrypt(field: string, plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.currentKey, iv);
    cipher.setAAD(Buffer.from(`lead:${field}`));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [VERSION, this.currentKeyId, ...[iv, cipher.getAuthTag(), ciphertext].map((b) => b.toString("base64url"))].join(":");
  }

  decrypt(field: string, stored: string): string {
    const [version, keyId, iv, tag, ciphertext] = stored.split(":");
    const key = this.keys.get(keyId ?? "");
    if (version !== VERSION || !key || !iv || !tag || ciphertext === undefined) {
      throw new Error("Valor cifrado em formato ou chave desconhecidos");
    }
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(`lead:${field}`));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  }

  /** Busca exata, exclusão por e-mail e chaves do rate limit, sem guardar o valor em claro. */
  hmac(value: string): string {
    return createHmac("sha256", this.hmacKey).update(value.trim().toLowerCase()).digest("hex");
  }
}
