"use strict";

const crypto = require("node:crypto");
const { TOTP_SECRET_BYTES, TOTP_DIGITS, TOTP_PERIOD_SECONDS } = require("./constants");

function generateTotpSecret() {
  const bytes = crypto.randomBytes(TOTP_SECRET_BYTES);
  return base32Encode(bytes);
}

function isValidTotpCode(value) {
  return /^\d{6}$/.test(value);
}

function verifyTotpCode(secretBase32, code, nowMs = Date.now()) {
  const now = Math.floor(nowMs / 1000);
  for (let skew = -1; skew <= 1; skew += 1) {
    const candidate = generateTotpCode(secretBase32, now + skew * TOTP_PERIOD_SECONDS);
    if (timingSafeStringEqual(candidate, code)) {
      return true;
    }
  }
  return false;
}

function generateTotpCode(secretBase32, unixSeconds) {
  const secret = base32Decode(secretBase32);
  const counter = Math.floor(unixSeconds / TOTP_PERIOD_SECONDS);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const digest = crypto.createHmac("sha1", secret).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, "0");
}

function timingSafeStringEqual(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function base32Encode(buffer) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += alphabet[(value << (5 - bits)) & 31];
  }

  return output;
}

function base32Decode(input) {
  const normalized = input.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const map = new Map();
  for (let i = 0; i < alphabet.length; i += 1) {
    map.set(alphabet[i], i);
  }

  let bits = 0;
  let value = 0;
  const bytes = [];

  for (const char of normalized) {
    if (!map.has(char)) {
      throw new Error("Invalid base32 string.");
    }

    value = (value << 5) | map.get(char);
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

module.exports = {
  generateTotpSecret,
  isValidTotpCode,
  verifyTotpCode,
  generateTotpCode,
  base32Encode,
  base32Decode,
};
