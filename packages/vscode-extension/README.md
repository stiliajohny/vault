# Vault (VS Code extension)

Browse vault status and entries, run unlock/lock/load/save flows, and list workspace `.env` files. Right‑click or use inline actions on a listed `.env` to **open** it or **save (encrypt) it to the vault**; use vault entries to **load (decrypt) to the workspace**. Uses the shared `@vault/core` library (bundled into the extension; no separate CLI install required).

## Where is the panel?

After install, click the **Vault** icon in the **left Activity Bar** (same strip as Explorer, Search, Source Control). The tree opens in the side panel. You need a **folder/workspace open** for paths and `vault.path` to resolve sensibly.

## Install from a VSIX

The standard format Visual Studio Code accepts is a **`.vsix`** file produced by [`@vscode/vsce`](https://github.com/microsoft/vscode-vsce).

From the monorepo root:

```bash
npm install
npm run package -w vault-vscode
```

This runs `vsce package` with bundled dependencies only and writes `packages/vscode-extension/vault-vscode-<version>.vsix`.

Install in VS Code:

- **CLI:** `code --install-extension packages/vscode-extension/vault-vscode-0.2.2.vsix` (adjust version in the filename), or  
- **UI:** Extensions view → `…` → **Install from VSIX…**

## Settings

- **`vault.path`**: Vault directory relative to the first workspace folder, or an absolute path (default: `vault`).

## Build

`vscode:prepublish` runs `esbuild` to produce `dist/extension.js`. Publishing or packaging via `vsce` triggers that script automatically.
