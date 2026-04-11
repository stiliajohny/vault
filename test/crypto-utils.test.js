const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  deriveKek,
  encryptWithKey,
  decryptWithKey,
  decryptLegacyEntry,
} = require("@vault/core").cryptoUtils;

test("v2 encrypt/decrypt round trip", () => {
  const dek = crypto.randomBytes(32);
  const payload = encryptWithKey(Buffer.from("KEY=value\n"), dek, {
    entryName: "demo",
    sourceFile: ".env",
    sourceDir: "repo",
  });

  const decrypted = decryptWithKey(payload, dek);
  assert.equal(decrypted.toString("utf8"), "KEY=value\n");
});

test("legacy v1 decrypt works", () => {
  const passphrase = "old-pass";
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKek(passphrase, salt, 210000);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from("OLD=1\n");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

  const payload = {
    version: 1,
    algorithm: "aes-256-gcm",
    kdf: {
      name: "pbkdf2-sha256",
      iterations: 210000,
      salt: salt.toString("base64"),
    },
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };

  const decrypted = decryptLegacyEntry(payload, passphrase);
  assert.equal(decrypted.toString("utf8"), "OLD=1\n");
});

test("v2 decrypt rejects wrong key", () => {
  const dek = crypto.randomBytes(32);
  const payload = encryptWithKey(Buffer.from("abc"), dek, {
    entryName: "x",
    sourceFile: "a",
    sourceDir: "b",
  });
  assert.throws(() => decryptWithKey(payload, crypto.randomBytes(32)), /Failed to decrypt entry/);
});
