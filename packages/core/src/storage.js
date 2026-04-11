"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { FILE_EXT, MANIFEST_FILE } = require("./constants");

async function readVaultManifest(vaultDir) {
  const manifestPath = path.join(vaultDir, MANIFEST_FILE);
  try {
    const raw = await fsp.readFile(manifestPath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }
    throw new Error(`Failed to read manifest ${manifestPath}: ${error.message}`);
  }
}

async function writeVaultManifest(vaultDir, manifest) {
  const manifestPath = path.join(vaultDir, MANIFEST_FILE);
  await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
}

function vaultManifestExists(vaultDir) {
  return fs.existsSync(path.join(vaultDir, MANIFEST_FILE));
}

async function readEntries(vaultDir) {
  await fsp.mkdir(vaultDir, { recursive: true });
  const vaultReal = await fsp.realpath(path.resolve(vaultDir));
  const files = await fsp.readdir(vaultDir);
  const entries = [];

  for (const fileName of files) {
    if (!fileName.endsWith(FILE_EXT)) {
      continue;
    }

    const fullPath = path.join(vaultDir, fileName);
    let resolvedPath;
    try {
      resolvedPath = await fsp.realpath(fullPath);
    } catch {
      continue;
    }
    if (resolvedPath !== vaultReal && !resolvedPath.startsWith(vaultReal + path.sep)) {
      continue;
    }

    const raw = await fsp.readFile(fullPath, "utf8");
    const payload = JSON.parse(raw);
    const fallbackName = fileName.slice(0, -FILE_EXT.length);
    entries.push({
      name: payload.entryName || fallbackName,
      path: fullPath,
      payload,
    });
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  return entries;
}

async function writeEntryFile(entryPath, payload) {
  await fsp.writeFile(entryPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
}

function entryPath(vaultDir, entryName) {
  return path.join(vaultDir, `${entryName}${FILE_EXT}`);
}

/**
 * Session file helpers need resolveSessionsDir from config.
 * @param {ReturnType<import("./config").createConfigApi>} configApi
 */
function createSessionStorage(configApi) {
  async function getSessionPath(vaultDir) {
    const normalizedVault = path.resolve(vaultDir);
    const digest = crypto.createHash("sha256").update(normalizedVault).digest("hex");
    const sessionsDir = configApi.resolveSessionsDir();
    await fsp.mkdir(sessionsDir, { recursive: true });
    return path.join(sessionsDir, `${digest}.json`);
  }

  async function readSession(vaultDir) {
    const sessionPath = await getSessionPath(vaultDir);
    try {
      const raw = await fsp.readFile(sessionPath, "utf8");
      const session = JSON.parse(raw);
      if (!session || typeof session !== "object") {
        return null;
      }

      if (!session.expiresAt || Number.isNaN(Date.parse(session.expiresAt))) {
        await safeUnlink(sessionPath);
        return null;
      }

      if (Date.now() >= Date.parse(session.expiresAt)) {
        await safeUnlink(sessionPath);
        return null;
      }

      if (!session.dek || typeof session.dek !== "string") {
        await safeUnlink(sessionPath);
        return null;
      }

      return {
        dek: Buffer.from(session.dek, "base64"),
        expiresAt: session.expiresAt,
      };
    } catch (error) {
      if (error.code === "ENOENT") {
        return null;
      }
      throw new Error(`Failed to read session: ${error.message}`);
    }
  }

  async function writeSession(vaultDir, session) {
    const sessionPath = await getSessionPath(vaultDir);
    await fsp.writeFile(sessionPath, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
  }

  async function deleteSession(vaultDir) {
    const sessionPath = await getSessionPath(vaultDir);
    await safeUnlink(sessionPath);
  }

  return {
    getSessionPath,
    readSession,
    writeSession,
    deleteSession,
  };
}

async function safeUnlink(filePath) {
  try {
    await fsp.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

module.exports = {
  readVaultManifest,
  writeVaultManifest,
  vaultManifestExists,
  readEntries,
  writeEntryFile,
  entryPath,
  createSessionStorage,
  safeUnlink,
};
