"use strict";

const path = require("node:path");
const os = require("node:os");
const vscode = require("vscode");
const vaultCore = require("@vault/core");

/**
 * Build a vault runtime for the current VS Code workspace (logical cwd = first workspace folder).
 * @param {vscode.ExtensionContext} context
 * @returns {import("@vault/core/src/runtime").VaultRuntime}
 */
function runtimeForWorkspace(context) {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const cwd = folder ? folder.uri.fsPath : process.cwd();
  return {
    cwd,
    env: process.env,
    homedir: os.homedir(),
    stdinIsTTY: false,
  };
}

/**
 * Resolve configured vault directory (absolute).
 * @param {vscode.ExtensionContext} context
 * @returns {string}
 */
function resolveVaultDirPath(context) {
  const config = vscode.workspace.getConfiguration("vault");
  const raw = config.get("path", "vault");
  const rt = runtimeForWorkspace(context);
  if (path.isAbsolute(raw)) {
    return raw;
  }
  return path.resolve(rt.cwd, raw);
}

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  const output = vscode.window.createOutputChannel("Vault");

  const tree = new VaultTreeProvider(context, output);
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("vaultEntries", tree),
    vscode.commands.registerCommand("vault.refresh", () => tree.refresh()),
    vscode.commands.registerCommand("vault.unlock", () => unlockVault(context, output)),
    vscode.commands.registerCommand("vault.lock", () => lockVault(context, output)),
    vscode.commands.registerCommand("vault.status", () => showStatus(context, output)),
    vscode.commands.registerCommand("vault.loadEntry", (item) => loadEntry(context, output, item)),
    vscode.commands.registerCommand("vault.saveActiveFile", () => saveActiveFile(context, output)),
    vscode.commands.registerCommand("vault.saveEnvFileToVault", (item) => saveEnvFileToVault(context, output, item)),
    vscode.commands.registerCommand("vault.openEnvFile", (item) => openEnvFile(item)),
    vscode.commands.registerCommand("vault.deleteEntry", (item) => deleteEntry(context, output, item))
  );

  vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("vault.path")) {
      tree.refresh();
    }
  });

  const watcher = vscode.workspace.createFileSystemWatcher("**/{vault,.env}*/**");
  watcher.onDidChange(() => tree.refresh());
  watcher.onDidCreate(() => tree.refresh());
  watcher.onDidDelete(() => tree.refresh());
  context.subscriptions.push(watcher, output);
}

/**
 * @implements {vscode.TreeDataProvider<VaultTreeItem>}
 */
class VaultTreeProvider {
  /**
   * @param {vscode.ExtensionContext} context
   * @param {vscode.OutputChannel} output
   */
  constructor(context, output) {
    this.context = context;
    this.output = output;
    this._onDidChange = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChange.event;
  }

  refresh() {
    this._onDidChange.fire();
  }

  /**
   * @returns {vscode.ProviderResult<VaultTreeItem>}
   */
  getTreeItem(element) {
    return element;
  }

  /**
   * @param {VaultTreeItem | undefined} element
   * @returns {Promise<VaultTreeItem[]>}
   */
  async getChildren(element) {
    if (element) {
      return [];
    }
    const vaultDir = resolveVaultDirPath(this.context);
    const rt = runtimeForWorkspace(this.context);
    const ctx = vaultCore.createVaultContext(rt);
    const items = [];

    try {
      const status = await ctx.getVaultStatus(vaultDir);
      items.push(
        new VaultTreeItem(
          `status: ${status.initialized ? (status.unlocked ? "unlocked" : "locked") : "not initialized"}`,
          vscode.TreeItemCollapsibleState.None,
          "status"
        )
      );

      if (status.initialized) {
        const entries = await ctx.getEntriesList(vaultDir);
        for (const e of entries) {
          items.push(
            new VaultTreeItem(
              e.name,
              vscode.TreeItemCollapsibleState.None,
              `entry-${e.name}`,
              e.name
            )
          );
        }
      }
    } catch (err) {
      this.output.appendLine(String(err && err.message ? err.message : err));
      items.push(
        new VaultTreeItem(
          `Error: ${err && err.message ? err.message : err}`,
          vscode.TreeItemCollapsibleState.None,
          "error"
        )
      );
    }

    const envUris = await vscode.workspace.findFiles(
      "**/.env",
      "**/node_modules/**",
      50
    );
    for (const uri of envUris) {
      const rel = vscode.workspace.asRelativePath(uri);
      items.push(
        new VaultTreeItem(
          `.env: ${rel}`,
          vscode.TreeItemCollapsibleState.None,
          "envfile",
          undefined,
          uri
        )
      );
    }

    return items;
  }
}

class VaultTreeItem extends vscode.TreeItem {
  /**
   * @param {string} label
   * @param {vscode.TreeItemCollapsibleState} collapsibleState
   * @param {string} contextValue
   * @param {string} [entryName]
   * @param {vscode.Uri} [envUri]
   */
  constructor(label, collapsibleState, contextValue, entryName, envUri) {
    super(label, collapsibleState);
    this.contextValue = contextValue;
    this.entryName = entryName;
    this.envUri = envUri;
    if (envUri) {
      this.resourceUri = envUri;
      this.command = {
        command: "vault.openEnvFile",
        title: "Open file",
        arguments: [envUri.fsPath],
      };
    }
  }
}

/**
 * Open a workspace .env in the editor (tree click or context menu).
 * @param {VaultTreeItem | string | undefined} itemOrPath
 * @returns {Promise<void>}
 */
async function openEnvFile(itemOrPath) {
  const uri = resolveEnvUri(itemOrPath);
  if (!uri) {
    vscode.window.showWarningMessage("Select a workspace .env file in the Vault tree.");
    return;
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc);
}

/**
 * @param {VaultTreeItem | string | undefined} itemOrPath
 * @returns {vscode.Uri | undefined}
 */
function resolveEnvUri(itemOrPath) {
  if (!itemOrPath) {
    return undefined;
  }
  if (typeof itemOrPath === "string") {
    return vscode.Uri.file(itemOrPath);
  }
  return itemOrPath.envUri;
}

/**
 * @param {vscode.ExtensionContext} context
 */
function makeCtx(context) {
  const rt = runtimeForWorkspace(context);
  return vaultCore.createVaultContext(rt);
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 */
async function unlockVault(context, output) {
  const vaultDir = resolveVaultDirPath(context);
  const passphrase = await vscode.window.showInputBox({
    prompt: "Vault passphrase",
    password: true,
    ignoreFocusOut: true,
  });
  if (!passphrase) {
    return;
  }
  const ctx = makeCtx(context);
  const st = await ctx.getVaultStatus(vaultDir);
  let totpCode;
  if (st.hasTotp) {
    totpCode =
      (await vscode.window.showInputBox({
        prompt: "TOTP code",
        ignoreFocusOut: true,
      })) || "";
  }
  try {
    await ctx.unlockWithCredentials(vaultDir, {
      passphrase,
      totpCode: totpCode || undefined,
      silent: true,
    });
    output.appendLine("Vault unlocked.");
    vscode.window.showInformationMessage("Vault unlocked.");
  } catch (err) {
    output.appendLine(String(err && err.message ? err.message : err));
    vscode.window.showErrorMessage(String(err && err.message ? err.message : err));
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 */
async function lockVault(context, output) {
  const vaultDir = resolveVaultDirPath(context);
  try {
    await makeCtx(context).lockVault(vaultDir);
    output.appendLine("Vault locked.");
    vscode.window.showInformationMessage("Vault locked.");
  } catch (err) {
    output.appendLine(String(err && err.message ? err.message : err));
    vscode.window.showErrorMessage(String(err && err.message ? err.message : err));
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 */
async function showStatus(context, output) {
  const vaultDir = resolveVaultDirPath(context);
  try {
    const s = await makeCtx(context).getVaultStatus(vaultDir);
    const msg = `initialized=${s.initialized} unlocked=${s.unlocked} expires=${s.expiresAt || "n/a"}`;
    output.appendLine(msg);
    vscode.window.showInformationMessage(msg);
  } catch (err) {
    output.appendLine(String(err && err.message ? err.message : err));
    vscode.window.showErrorMessage(String(err && err.message ? err.message : err));
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 * @param {VaultTreeItem | undefined} item
 */
async function loadEntry(context, output, item) {
  const name = item && item.entryName;
  if (!name) {
    vscode.window.showWarningMessage("Select a vault entry.");
    return;
  }
  const vaultDir = resolveVaultDirPath(context);
  const rt = runtimeForWorkspace(context);
  const ctx = makeCtx(context);
  try {
    const entries = await ctx.getEntriesList(vaultDir);
    const found = entries.find((e) => e.name === name);
    const targetName = found && found.payload && found.payload.sourceFile ? found.payload.sourceFile : ".env";
    const targetPath = vaultCore.resolvePathUnderBase(rt.cwd, targetName);
    await ctx.loadEntryToPath(vaultDir, name, targetPath, { force: true, silent: true });
    output.appendLine(`Loaded ${name} → ${targetPath}`);
    vscode.window.showInformationMessage(`Loaded ${name}`);
  } catch (err) {
    output.appendLine(String(err && err.message ? err.message : err));
    vscode.window.showErrorMessage(String(err && err.message ? err.message : err));
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 */
async function saveActiveFile(context, output) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.isUntitled) {
    vscode.window.showWarningMessage("Save the file to disk first, then run again.");
    return;
  }
  await saveFilePathToVault(context, output, editor.document.uri.fsPath);
}

/**
 * Encrypt a workspace file into the vault (from a tree item).
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 * @param {VaultTreeItem | undefined} item
 * @returns {Promise<void>}
 */
async function saveEnvFileToVault(context, output, item) {
  const uri = item && item.envUri;
  if (!uri) {
    vscode.window.showWarningMessage("Right-click a listed .env file, or use Save Active File to Vault.");
    return;
  }
  await saveFilePathToVault(context, output, uri.fsPath);
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 * @param {string} fsPath
 * @returns {Promise<void>}
 */
async function saveFilePathToVault(context, output, fsPath) {
  const vaultDir = resolveVaultDirPath(context);
  const base = path.basename(fsPath).replace(/[^a-zA-Z0-9._-]+/g, "-") || "env";
  const entryName =
    (await vscode.window.showInputBox({
      prompt: "Entry name in vault (encrypt)",
      value: base,
    })) || base;
  const ctx = makeCtx(context);
  try {
    await ctx.saveFileToVault(vaultDir, fsPath, entryName, {
      silent: true,
      force: false,
      remove: false,
    });
    output.appendLine(`Saved ${entryName} from ${fsPath}`);
    vscode.window.showInformationMessage(`Encrypted and saved as “${entryName}” in vault`);
  } catch (err) {
    output.appendLine(String(err && err.message ? err.message : err));
    vscode.window.showErrorMessage(String(err && err.message ? err.message : err));
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {vscode.OutputChannel} output
 * @param {VaultTreeItem | undefined} item
 */
async function deleteEntry(context, output, item) {
  const name = item && item.entryName;
  if (!name) {
    return;
  }
  const confirm = await vscode.window.showWarningMessage(`Delete vault entry "${name}"?`, { modal: true }, "Delete");
  if (confirm !== "Delete") {
    return;
  }
  const vaultDir = resolveVaultDirPath(context);
  try {
    await makeCtx(context).deleteEntryByName(vaultDir, name);
    output.appendLine(`Deleted ${name}`);
    vscode.window.showInformationMessage(`Deleted ${name}`);
  } catch (err) {
    output.appendLine(String(err && err.message ? err.message : err));
    vscode.window.showErrorMessage(String(err && err.message ? err.message : err));
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
