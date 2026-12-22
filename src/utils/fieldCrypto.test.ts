import { randomBytes } from "node:crypto";
import { describe, expect, it } from "@jest/globals";
import { FieldCrypto } from "./fieldCrypto";

const key = () => randomBytes(32).toString("base64");
const k1 = key();
const k2 = key();
const hmacKey = key();
const v1 = new FieldCrypto({ keys: `k1:${k1}`, currentKeyId: "k1", hmacKey });

describe("FieldCrypto (ADR-19, AC-C2)", () => {
  it("round-trips unicode and never repeats a ciphertext", () => {
    const text = "João Müller 日本語 🎻";
    const stored = v1.encrypt("name", text);
    expect(stored.startsWith("v1:k1:")).toBe(true);
    expect(stored).not.toContain("João");
    expect(v1.decrypt("name", stored)).toBe(text);
    expect(v1.encrypt("name", text)).not.toBe(stored);
    expect(v1.decrypt("notes", v1.encrypt("notes", ""))).toBe("");
  });

  it("fails with another field's AAD, a tampered tag, or an unknown key", () => {
    const stored = v1.encrypt("name", "Ana");
    expect(() => v1.decrypt("email", stored)).toThrow();
    const parts = stored.split(":");
    parts[3] = Buffer.alloc(16).toString("base64url");
    expect(() => v1.decrypt("name", parts.join(":"))).toThrow();
    // Tag truncada enfraquece o GCM: precisa ser recusada, não aceita.
    parts[3] = Buffer.alloc(4).toString("base64url");
    expect(() => v1.decrypt("name", parts.join(":"))).toThrow();
    const other = new FieldCrypto({ keys: `k1:${k2}`, currentKeyId: "k1", hmacKey });
    expect(() => other.decrypt("name", stored)).toThrow();
    expect(() => v1.decrypt("name", "texto em claro")).toThrow();
  });

  it("rotates: old key still decrypts, new writes use the current key", () => {
    const rotated = new FieldCrypto({ keys: `k1:${k1},k2:${k2}`, currentKeyId: "k2", hmacKey });
    expect(rotated.decrypt("name", v1.encrypt("name", "Ana"))).toBe("Ana");
    expect(rotated.encrypt("name", "Ana").startsWith("v1:k2:")).toBe(true);
  });

  it("normalizes e-mails before hashing", () => {
    expect(v1.hmac(" Ana@Example.com ")).toBe(v1.hmac("ana@example.com"));
  });

  it("rejects malformed key configuration", () => {
    expect(() => new FieldCrypto({ keys: "k1:curta", currentKeyId: "k1", hmacKey })).toThrow();
    expect(() => new FieldCrypto({ keys: `k1:${k1}`, currentKeyId: "k9", hmacKey })).toThrow();
  });
});
