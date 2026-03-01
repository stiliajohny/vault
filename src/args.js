"use strict";

function parseArgs(args) {
  const parsed = { _: [] };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      parsed._.push(arg);
      continue;
    }

    const key = arg.slice(2);
    if (key === "remove" || key === "force" || key === "no-totp" || key === "no-backup") {
      parsed[key] = true;
      continue;
    }
    // Avoid secrets in argv (visible in process list); consume but do not store.
    if (key === "passphrase" || key === "totp-code") {
      const value = args[i + 1];
      if (value && !value.startsWith("--")) {
        i += 1;
      }
      continue;
    }

    const value = args[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }

    parsed[key] = value;
    i += 1;
  }

  return parsed;
}

module.exports = {
  parseArgs,
};
