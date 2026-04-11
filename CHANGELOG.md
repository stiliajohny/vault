# Changelog

## 0.2.3 - 2026-04-11

### Added

- VS Code: when the vault has no manifest, the tree shows **Create vault** onboarding (clickable status + hint row), a **Create vault (encrypt first file)** toolbar button, and **Unlock/Lock** only after initialization. **Encrypt file** / **Create vault** opens a file dialog if no `.env*` files exist in the workspace.

### Fixed

- VS Code: first-time **save to vault** from the editor supplies `promptSecret` / `promptLine` and uses **passphrase-only** creation (`noTotp`) so initialization works without a TTY (use CLI for TOTP-on-create).

## 0.2.2 - 2026-04-11

### Added

- VS Code: **Unlock** / **Lock** in the Vault view title bar; **Open** / **Save this .env to vault** on `.env` tree rows (context menu + inline encrypt); click a listed `.env` to open it in the editor. Clearer command titles for encrypt/decrypt wording.

## 0.2.1 - 2026-04-11

### Changed

- VS Code: move Vault tree from Explorer footer to a dedicated **Activity Bar** container with a lock icon so the panel is easy to find.

## 0.2.0 - 2026-04-11

### Added

- npm workspace monorepo: `@vault/core`, `vault-cli`, `vault-vscode`.
- Injected runtime (`cwd`, `env`, `homedir`) for config/vault resolution; programmatic `options.log` / prompt hooks for non-CLI callers.
- VS Code extension (Explorer view, vault commands, optional `**/.env` listing).
- GitHub Actions CI workflow (lint, test, build extension).

### Changed

- CLI and TUI moved under `packages/cli` and consume `@vault/core`.
- GitHub/GitLab remote helpers accept `process.env` from the active runtime (CLI vs editor).

## 0.1.0 - 2026-02-11

### Added

- Vault-level passphrase + TOTP unlock model.
- Save/load/list/delete command set with searchable interactive selection.
- Default vault configuration support.
- Legacy v1 entry decryption compatibility.
- Unit/integration tests using `node:test`.
- Security and architecture documentation.

### Changed

- CLI command name standardized to `vault`.
- Internal codebase refactored into modular `src/` architecture.
