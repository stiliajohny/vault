# vault

`vault` is a local-first CLI for securely saving and restoring secret files (commonly `.env`) with a vault-level passphrase + TOTP model.

## Why

Many developers remove inactive repos to keep machines clean, then lose time recreating local secret files. `vault` lets you encrypt those files and restore them later without storing plaintext in git.

## Features

- Vault-level security model: one passphrase + one TOTP seed per vault.
- AES-256-GCM encrypted entries with metadata (`sourceFile`, `sourceDir`, timestamp).
- Short-lived unlock sessions (default 10 minutes).
- Interactive searchable selection for `load` and `delete` (by entry, filename, or source folder).
- Legacy read compatibility for v1 encrypted entries.
- Zero external runtime dependencies.

## Install

```bash
npm install
npm link
vault help
```

## Core Commands

```bash
vault save <filename> [--remove]
vault load
vault list
vault delete
vault unlock
vault lock
vault status
vault set-vault --vault <dir> [--ttl <seconds>]
vault show-config
```

## Typical Flow

1. Set a default vault once:

```bash
vault set-vault --vault ~/Documents/mac-provision/vault --ttl 600
```

2. Save a file (first save initializes passphrase + TOTP):

```bash
vault save /path/to/repo/.env --remove
```

3. Restore when needed:

```bash
vault load
```

## Non-interactive Use

```bash
export ENV_PULL_PASS='your-passphrase'
export ENV_PULL_TOTP='123456'

vault unlock --passphrase-env ENV_PULL_PASS --totp-env ENV_PULL_TOTP --ttl 600
vault save /path/to/repo/.env my-api --remove
```

## Security Notes

- Encrypted vault files are suitable for committing to git.
- Do not commit plaintext secret files.
- Treat `~/.vault/sessions/` as sensitive local cache.
- See [`SECURITY.md`](SECURITY.md) for threat model and operational guidance.

## Project Structure

- CLI entrypoint: `bin/vault.js`
- App orchestration: `src/app.js`
- Crypto: `src/crypto-utils.js`
- TOTP: `src/totp.js`
- Storage/session: `src/storage.js`
- Config paths: `src/config.js`
- Prompt handling: `src/prompts.js`
- Tests: `test/`

Architecture details: [`docs/architecture.md`](docs/architecture.md)

## Development

```bash
npm run lint
npm test
```

## License

MIT (`LICENSE`)
