const test = require("node:test");
const assert = require("node:assert/strict");

const {
  base32Decode,
  base32Encode,
  generateTotpCode,
  verifyTotpCode,
} = require("@vault/core").totp;

test("base32 round-trip", () => {
  const src = Buffer.from("vault-test-seed", "utf8");
  const encoded = base32Encode(src);
  const decoded = base32Decode(encoded);
  assert.deepEqual(decoded, src);
});

test("totp generation and verification", () => {
  const secret = "JBSWY3DPEHPK3PXP";
  const now = Date.parse("2026-02-11T16:00:00.000Z");
  const code = generateTotpCode(secret, Math.floor(now / 1000));
  assert.equal(code.length, 6);
  assert.equal(verifyTotpCode(secret, code, now), true);
  assert.equal(verifyTotpCode(secret, "000000", now), false);
});

test("base32 decode rejects invalid data", () => {
  assert.throws(() => base32Decode("BAD*CODE"), /Invalid base32 string/);
});
