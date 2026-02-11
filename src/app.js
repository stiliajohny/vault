"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { parseArgs } = require("./args");
const {
  PASS_ENV_ARG,
  TOTP_ENV_ARG,
  PBKDF2_ITERATIONS,
  DEK_BYTES,
  SALT_BYTES,
  TOTP_DIGITS,
  TOTP_PERIOD_SECONDS,
  DEFAULT_UNLOCK_TTL_SECONDS,
  PAYLOAD_VERSION,
  VAULT_ENV_VAR,
  DEFAULT_VAULT,
} = require("./constants");
const { resolveConfigPath, resolveSessionsDir, readConfig, readConfigSync, resolveVaultDir } = require("./config");
const { promptLine, promptWithDefault, promptSecret } = require("./prompts");
const { sanitizeEntryName, findByName, filterEntries, formatEntryLine } = require("./entries");
const {
  deriveKek,
  encryptBuffer,
  encryptWithKey,
  decryptWithKey,
  decryptBuffer,
  decryptLegacyEntry,
} = require("./crypto-utils");
const {
  readVaultManifest,
  writeVaultManifest,
  vaultManifestExists,
  readEntries,
  writeEntryFile,
  entryPath,
  getSessionPath,
  readSession,
  writeSession,
  deleteSession,
} = require("./storage");
const { generateTotpSecret, isValidTotpCode, verifyTotpCode, base32Decode } = require("./totp");

async function run(argv = process.argv) {
  const [, , command, ...rawArgs] = argv;
  const options = parseArgs(rawArgs);

  switch (command) {
    case "save":
      await saveCommand(options);
      break;
    case "load":
      await loadCommand(options);
      break;
    case "list":
      await listCommand(options);
      break;
    case "delete":
      await deleteCommand(options);
      break;
    case "unlock":
      await unlockCommand(options);
      break;
    case "lock":
      await lockCommand(options);
      break;
    case "status":
      await statusCommand(options);
      break;
    case "set-vault":
      await setVaultCommand(options);
      break;
    case "show-config":
      await showConfigCommand();
      break;
    case "help":
    case "--help":
    case "-h":
    case undefined:
      printHelp();
      break;
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

async function saveCommand(options) {
  const fileArg = options.file || options._[0];
  if (!fileArg) {
    throw new Error("save requires a filename. Example: vault save .env");
  }

  const sourcePath = path.resolve(process.cwd(), fileArg);
  const vaultDir = resolveVaultDir(options.vault);
  const entryName = await resolveEntryNameForSave(sourcePath, options);
  const encryptedPath = entryPath(vaultDir, entryName);

  await assertFileExists(sourcePath);
  await fsp.mkdir(vaultDir, { recursive: true });
  await ensureVaultInitialized(vaultDir, options);

  if (!options.force && fs.existsSync(encryptedPath)) {
    throw new Error(`${encryptedPath} already exists. Re-run with --force to overwrite.`);
  }

  const session = await ensureUnlocked(vaultDir, options);
  const raw = await fsp.readFile(sourcePath);
  const payload = encryptWithKey(raw, session.dek, {
    entryName,
    sourceFile: path.basename(sourcePath),
    sourceDir: path.basename(path.dirname(sourcePath)),
  });

  await writeEntryFile(encryptedPath, payload);

  if (options.remove) {
    await fsp.unlink(sourcePath);
  }

  process.stdout.write(`Saved encrypted env: ${encryptedPath}\n`);
  if (options.remove) {
    process.stdout.write(`Removed plaintext source: ${sourcePath}\n`);
  }
}

async function loadCommand(options) {
  const vaultDir = resolveVaultDir(options.vault);
  const manifest = await readVaultManifest(vaultDir);
  const entries = await readEntries(vaultDir);
  if (entries.length === 0) {
    throw new Error(`No entries found in ${vaultDir}`);
  }

  const selectedName = options.name || options._[0];
  const selected = selectedName ? findByName(entries, selectedName) : await promptEntrySelection(entries);
  if (!selected) {
    throw new Error("No matching entry found.");
  }

  let plaintext;
  if (selected.payload.version === 1) {
    process.stdout.write("Loading legacy entry format (v1).\n");
    const legacyPassphrase = await resolveSecret(PASS_ENV_ARG, options, "Enter legacy entry passphrase: ");
    plaintext = decryptLegacyEntry(selected.payload, legacyPassphrase);
  } else {
    if (!manifest) {
      throw new Error(`Vault is not initialized for v2 entries: ${vaultDir}`);
    }
    const session = await ensureUnlocked(vaultDir, options, manifest);
    plaintext = decryptWithKey(selected.payload, session.dek);
  }

  const defaultTargetName = selected.payload.sourceFile || ".env";
  const targetPath = path.resolve(process.cwd(), options.target || options._[1] || defaultTargetName);

  if (!options.force && fs.existsSync(targetPath)) {
    throw new Error(`${targetPath} already exists. Re-run with --force to overwrite.`);
  }

  await fsp.writeFile(targetPath, plaintext, { mode: 0o600 });
  process.stdout.write(`Decrypted ${selected.name} into ${targetPath}\n`);
}

async function listCommand(options) {
  const vaultDir = resolveVaultDir(options.vault);
  const manifest = await readVaultManifest(vaultDir);
  const entries = await readEntries(vaultDir);
  if (entries.length === 0 && !manifest) {
    process.stdout.write(`Vault is not initialized: ${vaultDir}\n`);
    return;
  }
  if (entries.length === 0) {
    process.stdout.write(`No entries found in ${vaultDir}\n`);
    return;
  }

  process.stdout.write(`Entries in ${vaultDir}:\n`);
  entries.forEach((entry, idx) => {
    process.stdout.write(`${String(idx + 1).padStart(2, " ")}. ${formatEntryLine(entry)}\n`);
  });
}

async function deleteCommand(options) {
  const vaultDir = resolveVaultDir(options.vault);
  const entries = await readEntries(vaultDir);
  if (entries.length === 0) {
    throw new Error(`No entries found in ${vaultDir}`);
  }

  const selectedName = options.name || options._[0];
  const selected = selectedName
    ? findByName(entries, selectedName)
    : await promptEntrySelectionInternal(entries, "delete");
  if (!selected) {
    throw new Error("No matching entry found.");
  }

  const confirm = await promptLine(`Delete '${selected.name}'? Type 'yes' to confirm: `);
  if (confirm.toLowerCase() !== "yes") {
    process.stdout.write("Delete canceled.\n");
    return;
  }

  await fsp.unlink(selected.path);
  process.stdout.write(`Deleted ${selected.name}\n`);
}

async function unlockCommand(options) {
  const vaultDir = resolveVaultDir(options.vault);
  const manifest = await readVaultManifest(vaultDir);
  if (!manifest) {
    throw new Error(`Vault is not initialized: ${vaultDir}`);
  }

  const session = await createUnlockedSession(vaultDir, options, manifest);
  process.stdout.write(`Vault unlocked until ${session.expiresAt}.\n`);
}

async function lockCommand(options) {
  const vaultDir = resolveVaultDir(options.vault);
  const sessionPath = await getSessionPath(vaultDir);
  if (!fs.existsSync(sessionPath)) {
    process.stdout.write("Vault already locked.\n");
    return;
  }

  await deleteSession(vaultDir);
  process.stdout.write("Vault locked.\n");
}

async function statusCommand(options) {
  const vaultDir = resolveVaultDir(options.vault);
  const manifest = await readVaultManifest(vaultDir);
  if (!manifest) {
    process.stdout.write(`Vault is not initialized: ${vaultDir}\n`);
    return;
  }

  const session = await readSession(vaultDir);
  if (session) {
    process.stdout.write(`Vault unlocked until ${session.expiresAt}.\n`);
    return;
  }

  process.stdout.write("Vault is locked.\n");
}

async function ensureVaultInitialized(vaultDir, options) {
  if (vaultManifestExists(vaultDir)) {
    return;
  }

  process.stdout.write(`Initializing vault at ${vaultDir}\n`);

  const passphrase = await resolveSecret(PASS_ENV_ARG, options, "Create vault passphrase: ");
  const confirm = options[PASS_ENV_ARG]
    ? passphrase
    : await resolveSecret(PASS_ENV_ARG, options, "Confirm vault passphrase: ");

  if (passphrase !== confirm) {
    throw new Error("Passphrases do not match.");
  }
  if (!passphrase) {
    throw new Error("Passphrase cannot be empty.");
  }

  const totpSecret = options["totp-secret"]
    ? options["totp-secret"].toUpperCase().replace(/\s+/g, "")
    : generateTotpSecret();

  base32Decode(totpSecret);
  process.stdout.write("Set this TOTP secret in your authenticator app:\n");
  process.stdout.write(`${totpSecret}\n`);
  process.stdout.write("Then enter the current 6-digit code to verify setup.\n");

  const code = await resolveCode(options, "Enter TOTP code: ");
  if (!isValidTotpCode(code)) {
    throw new Error("Invalid TOTP code format.");
  }
  if (!verifyTotpCode(totpSecret, code)) {
    throw new Error("TOTP code verification failed.");
  }

  const dek = crypto.randomBytes(DEK_BYTES);
  const salt = crypto.randomBytes(SALT_BYTES);
  const kek = deriveKek(passphrase, salt, PBKDF2_ITERATIONS);
  const wrappedDek = encryptBuffer(dek, kek);
  const encryptedTotpSecret = encryptBuffer(Buffer.from(totpSecret, "utf8"), kek);

  const manifest = {
    version: PAYLOAD_VERSION,
    algorithm: "aes-256-gcm",
    kdf: {
      name: "pbkdf2-sha256",
      iterations: PBKDF2_ITERATIONS,
      salt: salt.toString("base64"),
    },
    wrappedDek,
    encryptedTotpSecret,
    totp: {
      digits: TOTP_DIGITS,
      period: TOTP_PERIOD_SECONDS,
    },
    createdAt: new Date().toISOString(),
  };

  await writeVaultManifest(vaultDir, manifest);
  process.stdout.write(`Vault initialized: ${path.join(vaultDir, "vault.json")}\n`);
}

async function ensureUnlocked(vaultDir, options, manifestArg) {
  const existing = await readSession(vaultDir);
  if (existing) {
    return existing;
  }

  const manifest = manifestArg || (await readVaultManifest(vaultDir));
  if (!manifest) {
    throw new Error(`Vault is not initialized: ${vaultDir}`);
  }

  return createUnlockedSession(vaultDir, options, manifest);
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object") {
    throw new Error("Invalid vault manifest.");
  }
  if (manifest.version !== PAYLOAD_VERSION) {
    throw new Error(`Unsupported vault version: ${manifest.version}`);
  }
  if (manifest.algorithm !== "aes-256-gcm") {
    throw new Error(`Unsupported vault algorithm: ${manifest.algorithm}`);
  }
  if (!manifest.kdf || manifest.kdf.name !== "pbkdf2-sha256") {
    throw new Error("Unsupported vault KDF.");
  }
}

async function createUnlockedSession(vaultDir, options, manifest) {
  validateManifest(manifest);

  const passphrase = await resolveSecret(PASS_ENV_ARG, options, "Enter vault passphrase: ");
  if (!passphrase) {
    throw new Error("Passphrase cannot be empty.");
  }

  const salt = Buffer.from(manifest.kdf.salt, "base64");
  const kek = deriveKek(passphrase, salt, manifest.kdf.iterations);

  let dek;
  let totpSecret;
  try {
    dek = decryptBuffer(manifest.wrappedDek, kek);
    totpSecret = decryptBuffer(manifest.encryptedTotpSecret, kek).toString("utf8");
  } catch {
    throw new Error("Failed to unlock vault. Check passphrase.");
  }

  const code = await resolveCode(options, "Enter TOTP code: ");
  if (!isValidTotpCode(code)) {
    throw new Error("Invalid TOTP code format.");
  }
  if (!verifyTotpCode(totpSecret, code)) {
    throw new Error("Invalid TOTP code.");
  }

  const ttlSeconds = parseTtlSeconds(options);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const session = {
    version: 1,
    vaultPath: path.resolve(vaultDir),
    dek: dek.toString("base64"),
    expiresAt,
    createdAt: new Date().toISOString(),
  };

  await writeSession(vaultDir, session);
  return { dek, expiresAt };
}

function parseTtlSeconds(options) {
  if (options.ttl) {
    const ttl = Number.parseInt(options.ttl, 10);
    if (Number.isNaN(ttl) || ttl < 1) {
      throw new Error("--ttl must be a positive integer (seconds)");
    }
    return ttl;
  }

  const config = readConfigSync();
  if (Number.isInteger(config.unlockTtlSeconds) && config.unlockTtlSeconds > 0) {
    return config.unlockTtlSeconds;
  }

  return DEFAULT_UNLOCK_TTL_SECONDS;
}

async function setVaultCommand(options) {
  const vault = options.vault;
  if (!vault) {
    throw new Error("set-vault requires --vault <dir>.");
  }

  const resolvedVault = path.resolve(process.cwd(), vault);
  const configPath = resolveConfigPath();
  const configDir = path.dirname(configPath);
  const prior = await readConfig();
  const next = {
    ...prior,
    defaultVault: resolvedVault,
  };

  if (options.ttl) {
    const ttl = Number.parseInt(options.ttl, 10);
    if (Number.isNaN(ttl) || ttl < 1) {
      throw new Error("--ttl must be a positive integer (seconds)");
    }
    next.unlockTtlSeconds = ttl;
  }

  await fsp.mkdir(configDir, { recursive: true });
  await fsp.writeFile(configPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  process.stdout.write(`Default vault set to: ${resolvedVault}\n`);
  process.stdout.write(`Config file: ${configPath}\n`);
}

async function showConfigCommand() {
  const configPath = resolveConfigPath();
  const config = await readConfig();
  const defaultVault = config.defaultVault || "(not set)";
  const ttl = config.unlockTtlSeconds || DEFAULT_UNLOCK_TTL_SECONDS;
  process.stdout.write(`Config file: ${configPath}\n`);
  process.stdout.write(`defaultVault: ${defaultVault}\n`);
  process.stdout.write(`unlockTtlSeconds: ${ttl}\n`);
}

async function promptEntrySelection(entries) {
  return promptEntrySelectionInternal(entries, "load");
}

async function promptEntrySelectionInternal(entries, actionLabel) {
  let candidates = entries;

  while (true) {
    process.stdout.write(`Choose an env entry to ${actionLabel} (number or search by file/folder):\n`);
    candidates.forEach((entry, index) => {
      process.stdout.write(`${index + 1}. ${formatEntryLine(entry)}\n`);
    });

    const answer = (await promptLine("Selection/Search: ")).trim();
    if (!answer) {
      throw new Error("Selection cannot be empty.");
    }

    const selectedIndex = Number.parseInt(answer, 10) - 1;
    if (!Number.isNaN(selectedIndex) && selectedIndex >= 0 && selectedIndex < candidates.length) {
      return candidates[selectedIndex];
    }

    const filtered = filterEntries(entries, answer);
    if (filtered.length === 0) {
      process.stdout.write(`No matches for '${answer}'. Try again.\n`);
      continue;
    }
    if (filtered.length === 1) {
      return filtered[0];
    }

    process.stdout.write(`Found ${filtered.length} matches. Narrow your search or pick a number.\n`);
    candidates = filtered;
  }
}

async function resolveEntryNameForSave(sourcePath, options) {
  if (options.name || options._[1]) {
    return sanitizeEntryName(options.name || options._[1]);
  }

  const defaultName = sanitizeEntryName(path.basename(sourcePath));
  const answer = await promptWithDefault("What file name", defaultName);
  return sanitizeEntryName(answer || defaultName);
}

async function resolveSecret(envArgName, options, promptText) {
  const envName = options[envArgName];
  if (envName) {
    const value = process.env[envName];
    if (typeof value !== "string" || value.length === 0) {
      throw new Error(`Environment variable ${envName} is empty or not set.`);
    }
    return value;
  }

  return promptSecret(promptText);
}

async function resolveCode(options, promptText) {
  const envName = options[TOTP_ENV_ARG];
  if (envName) {
    const value = process.env[envName];
    if (typeof value !== "string" || value.length === 0) {
      throw new Error(`Environment variable ${envName} is empty or not set.`);
    }
    return value.trim();
  }

  return promptLine(promptText);
}

async function assertFileExists(filePath) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      throw new Error(`${filePath} is not a file.`);
    }
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`File not found: ${filePath}`);
    }
    throw error;
  }
}

function printHelp() {
  process.stdout.write(
    [
      "vault: encryption + unlock session for env files",
      "",
      "Usage:",
      "  vault save <filename> [--vault <dir>] [--remove] [--force] [--passphrase-env <ENV_VAR>] [--totp-env <ENV_VAR>] [--ttl <seconds>]",
      "  vault load [--vault <dir>] [--force] [--passphrase-env <ENV_VAR>] [--totp-env <ENV_VAR>] [--ttl <seconds>]",
      "  vault delete [name] [--vault <dir>]",
      "  vault list [--vault <dir>]",
      "  vault unlock [--vault <dir>] [--passphrase-env <ENV_VAR>] [--totp-env <ENV_VAR>] [--ttl <seconds>]",
      "  vault lock [--vault <dir>]",
      "  vault status [--vault <dir>]",
      "  vault set-vault --vault <dir> [--ttl <seconds>]",
      "  vault show-config",
      "",
      "Notes:",
      `  --vault resolution order: --vault flag, ${VAULT_ENV_VAR}, config default, ./${DEFAULT_VAULT}`,
      "  Vault initializes on first save: one passphrase + one TOTP secret for whole vault",
      "  --totp-secret can be supplied on first save to use a pre-existing TOTP seed",
      "  --remove deletes plaintext source after successful encryption",
      "  --ttl controls unlock session duration in seconds (default 600)",
      "  --passphrase-env and --totp-env read secrets from environment variables",
      `  Session files are stored in ${resolveSessionsDir()}`,
    ].join("\n")
  );
}

module.exports = {
  run,
};
