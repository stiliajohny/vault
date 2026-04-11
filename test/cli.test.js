const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const cliPath = path.resolve(__dirname, "..", "packages", "cli", "bin", "vault.js");
const secret = "JBSWY3DPEHPK3PXP";

function runCli(args, { cwd, env, input } = {}) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: "utf8",
  });

  if (result.status !== 0) {
    throw new Error(
      `CLI failed (${args.join(" ")}):\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`
    );
  }

  return result;
}

function base32Decode(input) {
  const normalized = input.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const values = new Map([...alphabet].map((ch, idx) => [ch, idx]));

  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of normalized) {
    const n = values.get(ch);
    if (n === undefined) {
      throw new Error("Invalid base32");
    }
    value = (value << 5) | n;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function totp(secretBase32) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

test("vault CLI save/list/load/delete flow", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "vault-cli-test-"));
  const repoA = path.join(root, "repoA");
  const repoB = path.join(root, "repoB");
  const vaultDir = path.join(root, "vault");
  const configPath = path.join(root, "config.json");
  await fsp.mkdir(repoA, { recursive: true });
  await fsp.mkdir(repoB, { recursive: true });
  await fsp.mkdir(vaultDir, { recursive: true });

  const sourceFile = path.join(repoA, "app.env");
  await fsp.writeFile(sourceFile, "API_KEY=test123\n", "utf8");

  const env = {
    ENV_PULL_CONFIG: configPath,
    ENV_PULL_PASS: "pass123",
    ENV_PULL_TOTP: totp(secret),
  };

  runCli(
    [
      "save",
      sourceFile,
      "--vault",
      vaultDir,
      "--remove",
      "--passphrase-env",
      "ENV_PULL_PASS",
      "--totp-env",
      "ENV_PULL_TOTP",
      "--totp-secret",
      secret,
    ],
    { env, input: "\n" }
  );

  assert.equal(fs.existsSync(sourceFile), false);
  const encFile = path.join(vaultDir, "app.env.env.enc.json");
  assert.equal(fs.existsSync(encFile), true);

  const payload = JSON.parse(await fsp.readFile(encFile, "utf8"));
  assert.equal(payload.sourceFile, "app.env");
  assert.equal(payload.sourceDir, "repoA");

  const list = runCli(["list", "--vault", vaultDir], { env }).stdout;
  assert.match(list, /file=app\.env/);
  assert.match(list, /dir=repoA/);

  runCli(["load", "--vault", vaultDir], { cwd: repoB, env, input: "repoA\n" });
  const restored = await fsp.readFile(path.join(repoB, "app.env"), "utf8");
  assert.equal(restored, "API_KEY=test123\n");

  runCli(["delete", "app.env", "--vault", vaultDir], { env, input: "yes\n" });
  const listAfterDelete = runCli(["list", "--vault", vaultDir], { env }).stdout;
  assert.match(listAfterDelete, /No entries found/);
});
