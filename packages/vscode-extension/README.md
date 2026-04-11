# Vault (VS Code extension)

Browse vault status, **workspace env files**, and **vault entries** from the **Vault** side bar (Activity Bar). Uses the shared `@vault/core` library (bundled into the extension; no separate CLI install required).

## Tree layout

- **Status** — initialized / locked / unlocked.
- **Workspace env files** — plaintext files matching `**/.env*` (up to 100 matches, `node_modules` excluded). Files whose names end in `.env.enc.json` are omitted (ciphertext blobs, not editable env text in this list).
- **Vault entries (encrypted)** — entries stored under your vault directory as `*.env.enc.json`.

### Linking plaintext to entries

When you save a file into the vault, `@vault/core` records **basename** and **parent folder name** (`sourceFile` / `sourceDir`). The tree uses that to show:

- On a workspace file: `vault: <entryName>` when a matching entry exists, or `no vault entry`.
- On a vault entry: `plaintext in workspace` when a workspace file matches the same metadata, or a short `from folder/file` hint when not.

If two different paths share the same parent folder name and filename, pairing can be ambiguous (same limitation as metadata-only matching).

## Actions

- **Encrypt:** right‑click a workspace env row → **Encrypt env file to vault**, or run **Vault: Encrypt env file to vault** from the Command Palette (Quick Pick if nothing is selected). If an entry name already exists, you can confirm **Overwrite**.
- **Decrypt / load:** right‑click a vault entry → **Load entry (decrypt to workspace)**, or run **Vault: Load entry (decrypt to workspace)** from the Command Palette to pick an entry.
- **Open:** click a workspace env row or use **Vault: Open env file** — opens the file in the editor.
- **Unlock / Lock / Refresh** — view title bar.

## Where is the panel?

After install, click the **Vault** icon in the **left Activity Bar**. You need a **folder/workspace open** for paths and `vault.path` to resolve sensibly.

## Install from a VSIX

From the monorepo root:

```bash
npm install
npm run package -w vault-vscode
```

Install in VS Code: Extensions → `…` → **Install from VSIX…**, or:

```bash
code --install-extension packages/vscode-extension/vault-vscode-0.2.3.vsix
```

(Adjust the filename to match `version` in `packages/vscode-extension/package.json`.)

## Settings

- **`vault.path`**: Vault directory relative to the first workspace folder, or an absolute path (default: `vault`).

## Build

`vscode:prepublish` runs `esbuild` to produce `dist/extension.js`. Packaging with `vsce` runs that automatically.
