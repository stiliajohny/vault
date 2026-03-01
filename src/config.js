"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const {
  CONFIG_PATH_ENV_VAR,
  CONFIG_DIR,
  CONFIG_FILE,
  SESSIONS_DIR,
  DEFAULT_VAULT,
  VAULT_ENV_VAR,
  MANIFEST_FILE,
} = require("./constants");

function resolveConfigPath() {
  if (process.env[CONFIG_PATH_ENV_VAR]) {
    return path.resolve(process.env[CONFIG_PATH_ENV_VAR]);
  }

  const home = process.env.HOME || process.env.USERPROFILE;
  if (!home) {
    return path.resolve(process.cwd(), CONFIG_DIR, CONFIG_FILE);
  }

  return path.join(home, CONFIG_DIR, CONFIG_FILE);
}

function resolveSessionsDir() {
  const configPath = resolveConfigPath();
  return path.join(path.dirname(configPath), SESSIONS_DIR);
}

async function readConfig() {
  const configPath = resolveConfigPath();
  try {
    const raw = await fsp.readFile(configPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    if (error.code === "ENOENT") {
      return {};
    }
    throw new Error(`Failed to read config ${configPath}: ${error.message}`);
  }
}

function readConfigSync() {
  const configPath = resolveConfigPath();
  try {
    const raw = fs.readFileSync(configPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    if (error.code === "ENOENT") {
      return {};
    }
    return {};
  }
}

/**
 * Resolves the vault directory. When no vault is explicitly set (flag, env, or config),
 * if the current working directory already contains a vault manifest (vault.json),
 * that directory is used so that running from inside the vault folder works.
 */
function resolveVaultDir(vaultArg) {
  const config = readConfigSync();
  const configured =
    vaultArg || process.env[VAULT_ENV_VAR] || config.defaultVault || DEFAULT_VAULT;
  const resolved = path.resolve(process.cwd(), configured);
  if (!vaultArg && !process.env[VAULT_ENV_VAR] && !config.defaultVault) {
    const manifestInCwd = path.join(process.cwd(), MANIFEST_FILE);
    if (fs.existsSync(manifestInCwd)) {
      return path.resolve(process.cwd());
    }
  }
  return resolved;
}

module.exports = {
  resolveConfigPath,
  resolveSessionsDir,
  readConfig,
  readConfigSync,
  resolveVaultDir,
};
