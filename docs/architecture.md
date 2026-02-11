# Architecture

## Overview

`vault` is a local CLI for encrypting and restoring secret files using a vault-level key model.

Core workflow:

1. `save <file>` encrypts file content to a vault entry.
2. `load` decrypts an entry into the current working directory.
3. Unlock session caches a vault data key for a short TTL.

## Modules

- `bin/vault.js`: process entrypoint and top-level error handling.
- `src/app.js`: command orchestration and user-facing control flow.
- `src/crypto-utils.js`: encryption/decryption primitives and payload codecs.
- `src/totp.js`: base32 + TOTP generation/verification utilities.
- `src/storage.js`: vault manifest, encrypted entries, and session cache persistence.
- `src/config.js`: config/session path resolution and config read logic.
- `src/prompts.js`: terminal prompting primitives (line, hidden secret, defaulted prompt).
- `src/entries.js`: entry naming/search/filter/format helpers.
- `src/args.js`: minimal CLI flag parser.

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

- Chose zero external runtime dependencies for auditability and portability.
- Chose local file session cache for predictable CLI UX.
- Chose PBKDF2 for broad built-in compatibility (Node stdlib only).
