# Architecture

## Overview

`vault` is a local CLI and library for encrypting and restoring secret files using a vault-level key model. The repository is an **npm workspace** monorepo: shared logic lives in **`@vault/core`**, the **`vault-cli`** package provides the `vault` binary (including the terminal TUI), and **`vault-vscode`** is an optional editor extension that depends only on `@vault/core` (not on the CLI process).

Core workflow:

1. `save <file>` encrypts file content to a vault entry.
2. `load` decrypts an entry into the current working directory.
3. Unlock session caches a vault data key for a short TTL.

## Packages

### `@vault/core`

- **Runtime**: `createConfigApi(runtime)` resolves config paths, default vault, and sessions using an injected `{ cwd, env, homedir, stdinIsTTY }` (CLI uses `process`; the VS Code extension uses the workspace folder as `cwd`).
- **Vault operations**: `createVaultContext(runtime)` exposes commands and headless APIs (`getVaultStatus`, `getEntriesList`, `loadEntryToPath`, `saveFileToVault`, push/pull helpers, etc.) with optional `options.log`, `options.promptLine`, and `options.promptSecret` for non-CLI callers.
- **Modules**: `crypto-utils`, `totp`, `entries`, `env-parser`, `storage` (including session files under `~/.vault/sessions`), `backup`, `git-remote`, `remote-github`, `remote-gitlab`. GitHub Actions secret upload uses **libsodium** sealed boxes via `libsodium-wrappers`.

### `vault-cli`

- **Entry**: `packages/cli/bin/vault.js` → `packages/cli/src/run.js` (argument parsing, stdout/stderr, prompts wired into `@vault/core`).
- **TUI**: `packages/cli/src/tui.js` uses `neo-blessed` and calls the same `@vault/core` APIs as the non-interactive commands.

### `vault-vscode`

- Bundled extension host code loads `@vault/core` and uses a workspace-scoped runtime. The Explorer view lists vault status, entries (when the vault exists), and discovered `**/.env` files (editor-only discovery; the CLI does not scan the tree for `.env` files).

## Data Model

### Vault manifest (`vault.json`)

- Wrapped DEK (vault data encryption key)
- Encrypted TOTP seed
- KDF parameters and format metadata

### Entry (`*.env.enc.json`)

- AES-GCM encrypted file payload
- Metadata: `entryName`, `sourceFile`, `sourceDir`, `createdAt`

### Session cache

- Short-lived DEK cache in `~/.vault/sessions/<hash>.json`
- Expired or invalid sessions are auto-pruned on read

## Compatibility

- Current entry format: `version: 2`
- Read compatibility: legacy `version: 1` entries can still be decrypted

## Design Tradeoffs

- Core library is dependency-light except **libsodium-wrappers** for GitHub Actions secret encryption.
- Local file session cache for predictable CLI UX; the extension can use the same session files when `homedir` and config paths align with the CLI.
- PBKDF2 for broad built-in compatibility (Node `crypto`).

## Publishing (npm)

Publish order when releasing multiple packages: **`@vault/core` first**, then **`vault-cli`**, then **`vault-vscode`** (if publishing to a registry). Align semver according to your policy (independent versions vs lockstep).
