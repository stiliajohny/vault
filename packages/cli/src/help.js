"use strict";

const vaultCore = require("@vault/core");
const { createVaultContext, defaultRuntimeFromProcess } = vaultCore;
const { VAULT_ENV_VAR, DEFAULT_VAULT } = vaultCore.constants;

/**
 * Print CLI usage to stdout.
 */
function printHelp() {
  const ctx = createVaultContext(defaultRuntimeFromProcess());
  const sessionsDir = ctx.config.resolveSessionsDir();
  process.stdout.write(
    [
      "vault: encryption + unlock session for env files",
      "",
      "Usage:",
      "  vault save <filename> [--vault <dir>] [--remove] [--force] [--no-totp] [--passphrase-env <ENV_VAR>] [--totp-env <ENV_VAR>] [--ttl <seconds>]",
      "  vault load [--vault <dir>] [--force] [--passphrase-env <ENV_VAR>] [--totp-env <ENV_VAR>] [--ttl <seconds>]",
      "  vault delete [name] [--vault <dir>]",
      "  vault list [--vault <dir>]",
      "  vault unlock [--vault <dir>] [--passphrase-env <ENV_VAR>] [--totp-env <ENV_VAR>] [--ttl <seconds>]",
      "  vault lock [--vault <dir>]",
      "  vault status [--vault <dir>]",
      "  vault set-vault --vault <dir> [--ttl <seconds>]",
      "  vault show-config",
      "  vault push-secrets [--provider github|gitlab] [--repo <owner/repo|project-id>] [--name <entry>] [--no-backup] [--token-env <ENV_VAR>]",
      "  vault pull-secrets --provider gitlab --repo <project-id> [--name <entry>] [--no-backup] [--token-env <ENV_VAR>]",
      "  vault tui [--vault <dir>]",
      "",
      "Notes:",
      `  --vault resolution order: --vault flag, ${VAULT_ENV_VAR}, config default, ./${DEFAULT_VAULT}`,
      "  Vault initializes on first save: one passphrase; use --no-totp to skip TOTP",
      "  --totp-secret can be supplied on first save to use a pre-existing TOTP seed",
      "  --remove deletes plaintext source after successful encryption",
      "  --ttl controls unlock session duration in seconds (default 600)",
      "  --passphrase-env and --totp-env read secrets from environment variables (prefer over argv)",
      "Push to remote (GitHub Actions / GitLab CI):",
      "  From a git repo:  cd into the repo, run vault push-secrets (no --repo).",
      "  Vault will detect origin and ask: 'Push to origin? owner/repo (github). Confirm? [y/N]'.",
      "  With explicit repo: vault push-secrets --provider github --repo owner/repo [--name <entry>]",
      "  Token: set GITHUB_TOKEN or GITLAB_TOKEN, or use --token-env <ENV_VAR>. Backup by default; use --no-backup to skip.",
      "",
      "  pull-secrets: GitLab only (GitHub does not expose values). Backup by default.",
      `  Session files are stored in ${sessionsDir}`,
    ].join("\n")
  );
}

module.exports = {
  printHelp,
};
