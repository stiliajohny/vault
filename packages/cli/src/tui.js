"use strict";

const path = require("node:path");
const blessed = require("neo-blessed");
const vaultCore = require("@vault/core");
const { filterEntries, formatEntryLine } = vaultCore.entries;
const { DEFAULT_UNLOCK_TTL_SECONDS } = vaultCore.constants;
const { getGitRemote } = vaultCore.gitRemote;
const { resolvePathUnderBase } = vaultCore;

function getSize() {
  const rows = process.stdout.rows || 24;
  const cols = process.stdout.columns || 80;
  return { rows, cols };
}

/**
 * Map blessed keypress (ch, key) to the key names used by handle* functions.
 * @param {string} ch - Character from keypress.
 * @param {object} key - Blessed key object (name, full, ctrl, etc.)
 * @returns {string | null} Key name or null if no mapping.
 */
function keyFromBlessed(ch, key) {
  if (key && (key.ctrl) && key.name === "c") return "ctrl+c";
  const special = [
    "up",
    "down",
    "left",
    "right",
    "enter",
    "escape",
    "tab",
    "backspace",
  ];
  if (key && key.name && special.includes(key.name)) return key.name;
  if (ch === "\r" || ch === "\n") return "enter";
  if (ch && typeof ch === "string" && ch.length === 1) {
    if (ch === "q") return "q";
    if (ch === "L") return "cmd_load";
    if (ch === "D") return "cmd_delete";
    if (ch === "S") return "cmd_save";
    if (ch === "U") return "cmd_unlock";
    if (ch === "K") return "cmd_lock";
    if (ch === "C") return "cmd_config";
    if (ch === "V") return "cmd_view";
    if (ch === "P") return "cmd_remote";
    if (ch === "/") return "filter_start";
    return ch;
  }
  return null;
}

/**
 * Run the interactive TUI. Resolves vault from options (e.g. --vault), then runs the main loop.
 * @param {object} options - CLI options (vault path, etc.)
 * @returns {Promise<void>}
 */
async function runTui(options = {}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("TUI requires an interactive terminal (TTY).");
  }

  const ctx = vaultCore.createVaultContext(vaultCore.defaultRuntimeFromProcess());
  const vaultDir = ctx.resolveVaultDir(options.vault);
  const state = {
    ctx,
    view: "list",
    vaultDir,
    entries: [],
    status: { initialized: false, unlocked: false, expiresAt: null },
    selectedIndex: 0,
    filter: "",
    message: null,
    messageType: "info",
    form: {
      unlock: { passphrase: "", totp: "" },
      save: { filePath: "", entryName: "", remove: false },
      config: { vaultPath: "", ttl: String(DEFAULT_UNLOCK_TTL_SECONDS) },
      remote: { provider: "github", repo: "", entryName: "", direction: "push", tokenEnv: "" },
    },
    formFieldIndex: 0,
    confirmDeleteEntry: null,
    viewEnvContent: null,
    viewEnvName: null,
  };

  const screen = blessed.screen({
    smartCSR: true,
    title: "Vault",
    dockBorders: true,
  });

  const header = blessed.box({
    top: 0,
    left: 0,
    width: "100%",
    height: 3,
    border: { type: "line" },
    style: { border: { fg: "cyan" }, fg: "white" },
    content: "",
    tags: true,
  });
  screen.append(header);

  const contentBox = blessed.box({
    top: 3,
    left: 0,
    width: "100%",
    height: "100%-5",
    border: { type: "line" },
    style: { border: { fg: "blue" }, fg: "white" },
    scrollable: true,
    keys: true,
    mouse: true,
    tags: true,
    padding: { left: 1, right: 1, top: 1, bottom: 1 },
  });
  screen.append(contentBox);

  const footer = blessed.box({
    bottom: 0,
    left: 0,
    width: "100%",
    height: 2,
    border: { type: "line" },
    style: { border: { fg: "green" }, fg: "white" },
    content: "",
    tags: true,
  });
  screen.append(footer);

  const exit = () => {
    screen.destroy();
    process.exit(0);
  };

  const updateUI = () => {
    header.setContent(renderHeader(state));
    contentBox.setContent(renderContent(state));
    footer.setContent(renderFooter(state));
    screen.render();
  };

  screen.on("keypress", async (ch, key) => {
    const keyName = keyFromBlessed(ch, key);
    if (keyName === null) return;

    if (keyName === "ctrl+c" || keyName === "q") {
      if (state.view === "list") {
        exit();
      } else {
        state.view = "list";
        state.message = null;
      }
      updateUI();
      return;
    }

    if (keyName === "escape") {
      if (state.view === "remote-confirm") {
        state.view = "remote";
        state._pendingRemote = null;
      } else if (state.view === "view-env" || state.view !== "list") {
        state.view = "list";
        state.message = null;
      } else if (state.filter.length > 0) {
        state.filter = "";
      }
      updateUI();
      return;
    }

    switch (state.view) {
      case "list":
        await handleListKey(state, keyName);
        break;
      case "unlock":
        await handleUnlockFormKey(state, keyName);
        break;
      case "save":
        await handleSaveFormKey(state, keyName);
        break;
      case "config":
        await handleConfigFormKey(state, keyName);
        break;
      case "confirm-delete":
        await handleConfirmDeleteKey(state, keyName, exit);
        break;
      case "view-env":
        handleViewEnvKey(state, keyName);
        break;
      case "remote":
        await handleRemoteFormKey(state, keyName);
        break;
      case "remote-confirm":
        await handleRemoteConfirmKey(state, keyName);
        break;
      default:
        break;
    }
    updateUI();
  });

  await refreshData(state);
  updateUI();
}

/**
 * Build header content (title, vault path, status).
 * @param {object} state - TUI state.
 * @returns {string} Header content with blessed tags.
 */
function renderHeader(state) {
  const statusStr = state.status.initialized
    ? state.status.unlocked
      ? `{green-fg}Unlocked{/green-fg} until ${state.status.expiresAt || "?"}`
      : "{yellow-fg}Locked{/yellow-fg}"
    : "{gray-fg}Not initialized{/gray-fg}";
  return "{bold}{cyan-fg} Vault {/cyan-fg}{/bold}  {gray-fg}" + state.vaultDir + "{/gray-fg}  |  " + statusStr;
}

/**
 * Build footer content (key hints + message).
 * @param {object} state - TUI state.
 * @returns {string} Footer content with blessed tags.
 */
function renderFooter(state) {
  const hintsByView = {
    list: "L Load  V View  S Add .env  P Push/Pull remote  U Unlock  K Lock  D Delete  C Config  / Filter  ↑↓ jk  q Quit",
    unlock: "Tab next  Enter submit  Esc back",
    save: "Enter submit  Space toggle  Esc back",
    config: "Enter submit  Esc back",
    "confirm-delete": "y Yes  n No  Esc cancel",
    "view-env": "↑↓ scroll  b / Esc back to list",
    remote: "Tab next  Space toggle direction  Enter submit  Esc back",
    "remote-confirm": "y Confirm  n Cancel",
  };
  const hint = hintsByView[state.view] || "";
  const msg = state.message
    ? (state.messageType === "error"
      ? "{red-fg}" + state.message + "{/red-fg}"
      : state.messageType === "success"
        ? "{green-fg}" + state.message + "{/green-fg}"
        : "{yellow-fg}" + state.message + "{/yellow-fg}")
    : "";
  return hint + "\n" + msg;
}

/**
 * Build main content string from state (list, form, or env viewer). Uses blessed tags.
 * @param {object} state - TUI state.
 * @returns {string} Content for the content box.
 */
function renderContent(state) {
  const { rows, cols } = getSize();
  const out = [];
  let line = 0;
  const contentCols = Math.max(40, (cols || 80) - 4);

  const writeLine = (str = "") => {
    const s = String(str).slice(0, contentCols);
    out.push(s + "\n");
    line += 1;
  };

  if (state.view === "list") {
    const filtered = getFilteredEntries(state);
    writeLine("{bold}Entries{/bold}");
    writeLine("{gray-fg}Filter: " + (state.filter || "(none)") + "{/gray-fg}");
    writeLine("");
    if (filtered.length === 0 && !state.status.initialized) {
      writeLine("{yellow-fg}No entries yet.{/yellow-fg}");
      writeLine("");
      writeLine("  Add .env:  Press {bold}S{/bold} → enter path (e.g. .env) → Unlock with {bold}U{/bold} → then {bold}L{/bold} Load or {bold}V{/bold} View content.");
    } else if (filtered.length === 0) {
      writeLine("{gray-fg}No entries match filter.{/gray-fg}  Press / to filter, S to add .env.");
    } else {
      filtered.forEach((entry, i) => {
        const prefix = i === state.selectedIndex ? "{green-fg}▶ {/green-fg}" : "  ";
        writeLine(prefix + formatEntryLine(entry).slice(0, contentCols - 4));
      });
    }
    const pad = Math.max(0, (rows || 24) - 6 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "unlock") {
    writeLine("{bold}Unlock vault{/bold}");
    writeLine("");
    const u = state.form.unlock;
    writeLine((state.formFieldIndex === 0 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Passphrase: " + (u.passphrase ? "*".repeat(u.passphrase.length) : ""));
    writeLine((state.formFieldIndex === 1 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "TOTP code:  " + u.totp);
    writeLine("");
    writeLine("{gray-fg}Then you can Load (L) or View env content (V).{/gray-fg}");
    const pad = Math.max(0, (rows || 24) - 8 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "save") {
    writeLine("{bold}Add .env to vault{/bold}");
    writeLine("");
    const s = state.form.save;
    writeLine((state.formFieldIndex === 0 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "File path:   " + s.filePath);
    writeLine((state.formFieldIndex === 1 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Entry name:  " + s.entryName);
    writeLine((state.formFieldIndex === 2 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Remove source: " + (s.remove ? "yes" : "no"));
    writeLine((state.formFieldIndex === 3 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Use TOTP:    " + (s.useTotp ? "yes" : "no"));
    const pad = Math.max(0, (rows || 24) - 9 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "config") {
    writeLine("{bold}Config{/bold}");
    writeLine("");
    const c = state.form.config;
    writeLine((state.formFieldIndex === 0 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Vault path: " + c.vaultPath);
    writeLine((state.formFieldIndex === 1 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "TTL (sec):  " + c.ttl);
    const pad = Math.max(0, (rows || 24) - 7 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "confirm-delete") {
    const name = state.confirmDeleteEntry ? state.confirmDeleteEntry.name : "?";
    writeLine("{bold}Delete entry{/bold}: " + name);
    writeLine("");
    writeLine("  {green-fg}y{/green-fg} Yes   {red-fg}n{/red-fg} No");
    const pad = Math.max(0, (rows || 24) - 6 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "remote") {
    writeLine("{bold}Push / Pull remote secrets{/bold}");
    writeLine("");
    const r = state.form.remote;
    if (r.fromGitOrigin && r.repo) {
      writeLine("{green-fg}Detected from git origin.{/green-fg}");
      writeLine("");
    }
    writeLine((state.formFieldIndex === 0 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Provider:     " + r.provider);
    writeLine((state.formFieldIndex === 1 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Repo/Project:  " + r.repo);
    writeLine((state.formFieldIndex === 2 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Entry name:   " + r.entryName);
    writeLine((state.formFieldIndex === 3 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Direction:     " + r.direction);
    writeLine((state.formFieldIndex === 4 ? "{cyan-fg}▶{/cyan-fg} " : "  ") + "Token env:    " + (r.tokenEnv || "(default)"));
    writeLine("");
    writeLine("{gray-fg}Push = vault → GitHub/GitLab. Pull = GitLab → vault (backup by default).{/gray-fg}");
    const pad = Math.max(0, (rows || 24) - 11 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "remote-confirm") {
    writeLine("{bold}Confirm push to origin{/bold}");
    writeLine("");
    const pending = state._pendingRemote;
    const repoStr = pending ? `${pending.provider} ${pending.repo}` : "?";
    writeLine("  Push secrets to {cyan-fg}" + repoStr + "{/cyan-fg}");
    writeLine("");
    writeLine("  {green-fg}y{/green-fg} Confirm   {red-fg}n{/red-fg} Cancel");
    const pad = Math.max(0, (rows || 24) - 8 - line);
    for (let i = 0; i < pad; i++) writeLine();
  } else if (state.view === "view-env") {
    writeLine("{bold}Env content{/bold} — {cyan-fg}" + (state.viewEnvName || "?") + "{/cyan-fg}");
    writeLine("");
    const content = state.viewEnvContent || "";
    const lines = content.split(/\r?\n/);
    lines.forEach((ln) => {
      const trimmed = ln.slice(0, contentCols);
      if (trimmed.includes("=") && !trimmed.trimStart().startsWith("#")) {
        const eqIdx = trimmed.indexOf("=");
        writeLine("{green-fg}" + trimmed.slice(0, eqIdx + 1) + "{/green-fg}" + trimmed.slice(eqIdx + 1));
      } else {
        writeLine(trimmed);
      }
    });
    const pad = Math.max(0, (rows || 24) - 5 - line);
    for (let i = 0; i < pad; i++) writeLine();
  }

  return out.join("");
}

async function refreshData(state) {
  try {
    state.status = await state.ctx.getVaultStatus(state.vaultDir);
    state.entries = await state.ctx.getEntriesList(state.vaultDir);
  } catch (err) {
    state.entries = [];
    state.message = err.message || "Failed to load vault";
    state.messageType = "error";
  }
}

function getFilteredEntries(state) {
  if (!state.filter.trim()) return state.entries;
  return filterEntries(state.entries, state.filter);
}

async function handleListKey(state, key) {
  const filtered = getFilteredEntries(state);
  const maxIndex = Math.max(0, filtered.length - 1);

  if (key === "up" || key === "k") {
    state.selectedIndex = Math.max(0, state.selectedIndex - 1);
    return;
  }
  if (key === "down" || key === "j") {
    state.selectedIndex = Math.min(maxIndex, state.selectedIndex + 1);
    return;
  }
  if (key === "filter_start") {
    state.filter = "";
    state.selectedIndex = 0;
    state.message = "Type to filter";
    return;
  }
  if (key.length === 1) {
    state.filter += key;
    state.selectedIndex = 0;
    return;
  }
  if (key === "backspace") {
    state.filter = state.filter.slice(0, -1);
    state.selectedIndex = 0;
    return;
  }
  if (key === "enter" || key === "cmd_load") {
    if (filtered.length === 0) return;
    const entry = filtered[state.selectedIndex];
    if (!entry) return;
    if (!state.status.unlocked) {
          state.view = "unlock";
          state.formFieldIndex = 0;
          state._pendingAction = { type: "load", entry };
          return;
        }
    try {
      const targetName = entry.payload.sourceFile || ".env";
      // Restrict to cwd to prevent path traversal.
      const targetPath = resolvePathUnderBase(state.ctx.runtime.cwd, targetName);
      await state.ctx.loadEntryToPath(state.vaultDir, entry.name, targetPath, { force: true, silent: true });
      state.message = `Loaded ${entry.name} → ${targetPath}`;
      state.messageType = "success";
      await refreshData(state);
    } catch (err) {
      state.message = err.message || "Load failed";
      state.messageType = "error";
    }
    return;
  }
  if (key === "cmd_delete") {
    if (filtered.length === 0) return;
    const entry = filtered[state.selectedIndex];
    if (entry) {
      state.confirmDeleteEntry = entry;
      state.view = "confirm-delete";
    }
    return;
  }
  if (key === "cmd_save") {
    state.view = "save";
    state.formFieldIndex = 0;
    state.form.save = { filePath: ".env", entryName: "", remove: false, useTotp: true };
    return;
  }
  if (key === "cmd_unlock") {
    if (!state.status.initialized) {
      state.message = "Vault not initialized. Save a file first.";
      state.messageType = "error";
      return;
    }
    state.view = "unlock";
    state.formFieldIndex = 0;
    state.form.unlock = { passphrase: "", totp: "" };
    state._pendingAction = null;
    return;
  }
  if (key === "cmd_lock") {
    try {
      await state.ctx.lockVault(state.vaultDir);
      state.message = "Vault locked.";
      state.messageType = "success";
      await refreshData(state);
    } catch (err) {
      state.message = err.message || "Lock failed";
      state.messageType = "error";
    }
    return;
  }
  if (key === "cmd_config") {
    try {
      const cfg = await state.ctx.getConfigForTui();
      state.form.config = {
        vaultPath: cfg.defaultVault || state.vaultDir,
        ttl: String(cfg.unlockTtlSeconds ?? DEFAULT_UNLOCK_TTL_SECONDS),
      };
      state.view = "config";
      state.formFieldIndex = 0;
    } catch (err) {
      state.message = err.message || "Failed to load config";
      state.messageType = "error";
    }
    return;
  }
  if (key === "cmd_remote") {
    const filtered = getFilteredEntries(state);
    const selectedEntry = filtered.length > 0 && filtered[state.selectedIndex]
      ? filtered[state.selectedIndex]
      : null;
    let provider = "github";
    let repo = "";
    let fromGitOrigin = false;
    try {
      const remote = await getGitRemote(state.ctx.runtime.cwd);
      if (remote) {
        provider = remote.provider;
        repo = remote.repo;
        fromGitOrigin = true;
      }
    } catch {
      // leave provider/repo empty
    }
    state.form.remote = {
      provider,
      repo,
      entryName: selectedEntry ? selectedEntry.name : "",
      direction: "push",
      tokenEnv: "",
      fromGitOrigin,
    };
    state.view = "remote";
    state.formFieldIndex = 0;
    return;
  }
  if (key === "cmd_view") {
    if (filtered.length === 0) return;
    const entry = filtered[state.selectedIndex];
    if (!entry) return;
    if (!state.status.unlocked) {
      state.view = "unlock";
      state.formFieldIndex = 0;
      state.form.unlock = { passphrase: "", totp: "" };
      state._pendingAction = { type: "view", entry };
      return;
    }
    try {
      const plain = await state.ctx.getEntryPlaintext(state.vaultDir, entry.name, { silent: true });
      state.viewEnvContent = plain;
      state.viewEnvName = entry.name;
      state.view = "view-env";
    } catch (err) {
      state.message = err.message || "View failed";
      state.messageType = "error";
    }
    return;
  }
}

async function handleUnlockFormKey(state, key) {
  const f = state.form.unlock;
  const fields = ["passphrase", "totp"];
  const idx = state.formFieldIndex % fields.length;

  if (key === "tab" || key === "down") {
    state.formFieldIndex = (state.formFieldIndex + 1) % fields.length;
    return;
  }
  if (key === "up") {
    state.formFieldIndex = (state.formFieldIndex - 1 + fields.length) % fields.length;
    return;
  }
  if (key === "enter") {
    await submitUnlock(state);
    return;
  }
  if (key === "backspace") {
    if (fields[idx] === "passphrase") f.passphrase = f.passphrase.slice(0, -1);
    else f.totp = f.totp.slice(0, -1);
    return;
  }
  if (key.length === 1) {
    if (fields[idx] === "passphrase") f.passphrase += key;
    else f.totp += key;
  }
}

async function submitUnlock(state) {
  const { passphrase, totp } = state.form.unlock;
  if (!passphrase.trim()) {
    state.message = "Passphrase required.";
    state.messageType = "error";
    return;
  }
  if (state.status.hasTotp && !totp.trim()) {
    state.message = "TOTP code required for this vault.";
    state.messageType = "error";
    return;
  }
  try {
    await state.ctx.unlockWithCredentials(state.vaultDir, {
      passphrase: passphrase.trim(),
      totpCode: totp.trim() || undefined,
      silent: true,
    });
    state.message = "Vault unlocked.";
    state.messageType = "success";
    state.view = "list";
    state.form.unlock = { passphrase: "", totp: "" };
    await refreshData(state);
    if (state._pendingAction && state._pendingAction.type === "load") {
      const entry = state._pendingAction.entry;
      // Restrict to cwd to prevent path traversal.
      const targetPath = resolvePathUnderBase(state.ctx.runtime.cwd, entry.payload.sourceFile || ".env");
      await state.ctx.loadEntryToPath(state.vaultDir, entry.name, targetPath, { force: true, silent: true });
      state.message = `Loaded ${entry.name} → ${targetPath}`;
      state._pendingAction = null;
    } else if (state._pendingAction && state._pendingAction.type === "view") {
      const entry = state._pendingAction.entry;
      const plain = await state.ctx.getEntryPlaintext(state.vaultDir, entry.name, { silent: true });
      state.viewEnvContent = plain;
      state.viewEnvName = entry.name;
      state.view = "view-env";
      state._pendingAction = null;
    }
  } catch (err) {
    state.message = err.message || "Unlock failed";
    state.messageType = "error";
  }
}

async function handleSaveFormKey(state, key) {
  const f = state.form.save;
  const fieldCount = 4;

  if (key === "tab" || key === "down") {
    state.formFieldIndex = (state.formFieldIndex + 1) % fieldCount;
    return;
  }
  if (key === "up") {
    state.formFieldIndex = (state.formFieldIndex - 1 + fieldCount) % fieldCount;
    return;
  }
  if (key === "enter" && state.formFieldIndex === fieldCount - 1) {
    await submitSave(state);
    return;
  }
  if (key === "enter") {
    state.formFieldIndex = (state.formFieldIndex + 1) % fieldCount;
    return;
  }
  const idx = state.formFieldIndex;
  if (idx === 2) {
    if (key === " " || key === "y" || key === "n" || key === "t" || key === "f") {
      f.remove = !f.remove;
    }
    return;
  }
  if (idx === 3) {
    if (key === " " || key === "y" || key === "n" || key === "t" || key === "f") {
      f.useTotp = !f.useTotp;
    }
    return;
  }
  if (key === "backspace") {
    if (idx === 0) f.filePath = f.filePath.slice(0, -1);
    else f.entryName = f.entryName.slice(0, -1);
    return;
  }
  if (key.length === 1) {
    if (idx === 0) f.filePath += key;
    else f.entryName += key;
  }
}

async function submitSave(state) {
  const { filePath, entryName, remove, useTotp } = state.form.save;
  if (!filePath.trim()) {
    state.message = "File path required.";
    state.messageType = "error";
    return;
  }
  try {
    // Restrict to cwd to prevent path traversal.
    const sourcePath = resolvePathUnderBase(state.ctx.runtime.cwd, filePath.trim());
    const name = entryName.trim() || path.basename(sourcePath);
    await state.ctx.saveFileToVault(state.vaultDir, sourcePath, name, {
      remove: !!remove,
      force: false,
      silent: true,
      noTotp: !useTotp,
    });
    state.message = `Saved ${name} to vault.`;
    state.messageType = "success";
    state.view = "list";
    await refreshData(state);
  } catch (err) {
    state.message = err.message || "Save failed";
    state.messageType = "error";
  }
}

async function handleRemoteFormKey(state, key) {
  const f = state.form.remote;
  const fieldCount = 5;
  const fields = ["provider", "repo", "entryName", "direction", "tokenEnv"];

  if (key === "tab" || key === "down") {
    state.formFieldIndex = (state.formFieldIndex + 1) % fieldCount;
    return;
  }
  if (key === "up") {
    state.formFieldIndex = (state.formFieldIndex - 1 + fieldCount) % fieldCount;
    return;
  }
  if (key === "enter") {
    await submitRemote(state);
    return;
  }
  const idx = state.formFieldIndex;
  if (idx === 0) {
    if (key === " " || key === "g" || key === "l") {
      f.provider = f.provider === "github" ? "gitlab" : "github";
    }
    return;
  }
  if (idx === 3) {
    if (key === " " || key === "p" || key === "u") {
      f.direction = f.direction === "push" ? "pull" : "push";
    }
    return;
  }
  if (key === "backspace") {
    if (idx === 1) f.repo = f.repo.slice(0, -1);
    else if (idx === 2) f.entryName = f.entryName.slice(0, -1);
    else if (idx === 4) f.tokenEnv = f.tokenEnv.slice(0, -1);
    return;
  }
  if (key.length === 1) {
    if (idx === 1) f.repo += key;
    else if (idx === 2) f.entryName += key;
    else if (idx === 4) f.tokenEnv += key;
  }
}

async function submitRemote(state) {
  const { provider, repo, entryName, direction, tokenEnv, fromGitOrigin } = state.form.remote;
  if (!repo.trim()) {
    state.message = "Repo/Project required.";
    state.messageType = "error";
    return;
  }
  if (direction === "push" && !entryName.trim()) {
    state.message = "Entry name required for push.";
    state.messageType = "error";
    return;
  }
  const opts = {
    vault: state.vaultDir,
    provider,
    repo: repo.trim(),
    name: entryName.trim() || undefined,
    silent: true,
  };
  if (tokenEnv.trim()) opts["token-env"] = tokenEnv.trim();
  if (direction === "push" && fromGitOrigin) {
    state._pendingRemote = opts;
    state.view = "remote-confirm";
    return;
  }
  try {
    await runRemoteSync(state, opts, direction, provider, repo.trim());
  } catch (err) {
    state.message = err.message || "Remote sync failed";
    state.messageType = "error";
  }
}

async function runRemoteSync(state, opts, direction, provider, repoTrimmed) {
  const remoteOpts = { ...opts, log: () => {} };
  if (direction === "push") {
    await state.ctx.pushSecretsCommand(remoteOpts);
    state.message = `Pushed secrets to ${provider} ${repoTrimmed}.`;
  } else {
    if (provider !== "gitlab") {
      state.message = "Pull is only supported for GitLab.";
      state.messageType = "error";
      return;
    }
    await state.ctx.pullSecretsCommand(remoteOpts);
    state.message = `Pulled variables from GitLab into vault.`;
  }
  state.messageType = "success";
  state.view = "list";
  state._pendingRemote = null;
  await refreshData(state);
}

async function handleRemoteConfirmKey(state, key) {
  if (key === "y" || key === "Y") {
    const opts = state._pendingRemote;
    if (!opts) {
      state.view = "list";
      return;
    }
    const { provider, repo } = state.form.remote;
    try {
      await runRemoteSync(state, opts, "push", provider, repo.trim());
    } catch (err) {
      state.message = err.message || "Push failed";
      state.messageType = "error";
      state.view = "list";
      state._pendingRemote = null;
    }
    return;
  }
  if (key === "n" || key === "N" || key === "escape") {
    state._pendingRemote = null;
    state.view = "remote";
  }
}

async function handleConfigFormKey(state, key) {
  const f = state.form.config;
  const idx = state.formFieldIndex % 2;

  if (key === "tab" || key === "down") {
    state.formFieldIndex = (state.formFieldIndex + 1) % 2;
    return;
  }
  if (key === "up") {
    state.formFieldIndex = (state.formFieldIndex - 1 + 2) % 2;
    return;
  }
  if (key === "enter") {
    await submitConfig(state);
    return;
  }
  if (key === "backspace") {
    if (idx === 0) f.vaultPath = f.vaultPath.slice(0, -1);
    else f.ttl = f.ttl.slice(0, -1);
    return;
  }
  if (key.length === 1) {
    if (idx === 0) f.vaultPath += key;
    else if (/\d/.test(key)) f.ttl += key;
  }
}

async function submitConfig(state) {
  const { vaultPath, ttl } = state.form.config;
  const ttlNum = Number.parseInt(ttl, 10);
  if (Number.isNaN(ttlNum) || ttlNum < 1) {
    state.message = "TTL must be a positive number.";
    state.messageType = "error";
    return;
  }
  try {
    await state.ctx.setConfigFromTui({
      defaultVault: path.resolve(state.ctx.runtime.cwd, vaultPath.trim()),
      unlockTtlSeconds: ttlNum,
    });
    state.vaultDir = path.resolve(state.ctx.runtime.cwd, vaultPath.trim());
    state.message = "Config saved.";
    state.messageType = "success";
    state.view = "list";
    await refreshData(state);
  } catch (err) {
    state.message = err.message || "Config save failed";
    state.messageType = "error";
  }
}

async function handleConfirmDeleteKey(state, key, exit) {
  if (key === "y" || key === "Y") {
    if (!state.confirmDeleteEntry) return;
    try {
      await state.ctx.deleteEntryByName(state.vaultDir, state.confirmDeleteEntry.name);
      state.message = `Deleted ${state.confirmDeleteEntry.name}.`;
      state.messageType = "success";
      await refreshData(state);
    } catch (err) {
      state.message = err.message || "Delete failed";
      state.messageType = "error";
    }
    state.confirmDeleteEntry = null;
    state.view = "list";
    return;
  }
  if (key === "n" || key === "N" || key === "escape") {
    state.confirmDeleteEntry = null;
    state.view = "list";
  }
}

function handleViewEnvKey(state, key) {
  if (key === "escape" || key === "b" || key === "q") {
    state.view = "list";
    state.viewEnvContent = null;
    state.viewEnvName = null;
  }
}

module.exports = {
  runTui,
};
