"use strict";

const os = require("node:os");

/**
 * @typedef {object} VaultRuntime
 * @property {string} cwd - Logical working directory (CLI: process.cwd(); extension: workspace folder).
 * @property {NodeJS.ProcessEnv} env - Environment variables for config paths and tokens.
 * @property {string} homedir - User home directory.
 * @property {boolean} [stdinIsTTY] - If false, interactive TOTP prompts are skipped unless overridden.
 */

/**
 * Default runtime for Node CLI using the current process.
 * @returns {VaultRuntime}
 */
function defaultRuntimeFromProcess() {
  return {
    cwd: process.cwd(),
    env: process.env,
    homedir: os.homedir(),
    stdinIsTTY: Boolean(process.stdin.isTTY),
  };
}

module.exports = {
  defaultRuntimeFromProcess,
};
