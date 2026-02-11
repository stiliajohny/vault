# Security

## Supported Version

This repository currently supports the latest `main` branch state.

## Threat Model

`vault` protects secrets-at-rest for local `.env` and similar files.

### In scope

- Protecting encrypted vault files committed to source control.
- Preventing plaintext secret exposure when repos are removed and restored later.
- Requiring passphrase + TOTP to unlock a vault session.

### Out of scope

- Malware or active compromise on a currently unlocked machine.
- Memory scraping while the process/session is active.
- Secrets leaked through shell history, screenshots, logs, clipboard, backups, or editor temp files.

## Crypto Details

- Entry encryption: AES-256-GCM
- Vault key wrapping: AES-256-GCM
- KDF: PBKDF2-SHA256 (210,000 iterations)
- TOTP: RFC 6238 style (6-digit, 30-second step, SHA-1)

## Operational Guidance

- Use a high-entropy passphrase (password manager generated recommended).
- Keep vault repositories private.
- Never commit plaintext `.env` files.
- Treat session cache files under `~/.vault/sessions/` as sensitive local artifacts.
- Prefer short unlock TTLs on shared machines.

## Reporting Security Issues

Please open a private report to the maintainer rather than posting a public issue with exploit details.
