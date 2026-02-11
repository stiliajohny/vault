"use strict";

const crypto = require("node:crypto");
const {
  IV_BYTES,
  KEY_BYTES,
  PAYLOAD_VERSION,
} = require("./constants");

function deriveKek(passphrase, salt, iterations) {
  return crypto.pbkdf2Sync(passphrase, salt, iterations, KEY_BYTES, "sha256");
}

function encryptBuffer(plaintext, key) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decryptBuffer(payload, key) {
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.ciphertext, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function encryptWithKey(plaintext, dek, metadata) {
  const encrypted = encryptBuffer(plaintext, dek);
  return {
    version: PAYLOAD_VERSION,
    algorithm: "aes-256-gcm",
    ...encrypted,
    entryName: metadata.entryName,
    sourceFile: metadata.sourceFile,
    sourceDir: metadata.sourceDir,
    createdAt: new Date().toISOString(),
  };
}

function decryptWithKey(payload, dek) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid encrypted entry.");
  }
  if (payload.version !== PAYLOAD_VERSION) {
    throw new Error(`Unsupported entry version: ${payload.version}`);
  }
  if (payload.algorithm !== "aes-256-gcm") {
    throw new Error(`Unsupported algorithm: ${payload.algorithm}`);
  }

  try {
    return decryptBuffer(payload, dek);
  } catch {
    throw new Error("Failed to decrypt entry.");
  }
}

function decryptLegacyEntry(payload, passphrase) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid legacy encrypted entry.");
  }
  if (payload.version !== 1) {
    throw new Error(`Unsupported legacy entry version: ${payload.version}`);
  }
  if (payload.algorithm !== "aes-256-gcm") {
    throw new Error(`Unsupported legacy algorithm: ${payload.algorithm}`);
  }
  if (!payload.kdf || payload.kdf.name !== "pbkdf2-sha256") {
    throw new Error("Unsupported legacy KDF.");
  }

  const salt = Buffer.from(payload.kdf.salt, "base64");
  const key = deriveKek(passphrase, salt, payload.kdf.iterations);
  try {
    return decryptBuffer(payload, key);
  } catch {
    throw new Error("Failed to decrypt legacy entry. Check passphrase.");
  }
}

module.exports = {
  deriveKek,
  encryptBuffer,
  decryptBuffer,
  encryptWithKey,
  decryptWithKey,
  decryptLegacyEntry,
};
