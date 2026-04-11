"use strict";

const { parseArgs } = require("./args");
const { createVaultContext, defaultRuntimeFromProcess } = require("@vault/core");
const { promptLine, promptSecret, promptWithDefault } = require("./prompts");
const { printHelp } = require("./help");

/**
 * Merge CLI stdio/prompt hooks into command options.
 * @param {object} options - Parsed argv options.
 * @returns {object}
 */
function withCliIo(options) {
  return {
    ...options,
    log: (s) => {
      process.stdout.write(s);
    },
    promptLine,
    promptSecret,
    promptWithDefault,
  };
}

/**
 * Main CLI entry (argv from process).
 * @param {string[]} [argv]
 * @returns {Promise<void>}
 */
async function run(argv = process.argv) {
  const [, , command, ...rawArgs] = argv;
  const options = parseArgs(rawArgs);
  const ctx = createVaultContext(defaultRuntimeFromProcess());
  const o = withCliIo(options);

  switch (command) {
    case "save":
      await ctx.saveCommand(o);
      break;
    case "load":
      await ctx.loadCommand(o);
      break;
    case "list":
      await ctx.listCommand(o);
      break;
    case "delete":
      await ctx.deleteCommand(o);
      break;
    case "unlock":
      await ctx.unlockCommand(o);
      break;
    case "lock":
      await ctx.lockCommand(o);
      break;
    case "status":
      await ctx.statusCommand(o);
      break;
    case "set-vault":
      await ctx.setVaultCommand(o);
      break;
    case "show-config":
      await ctx.showConfigCommand(withCliIo({}));
      break;
    case "push-secrets":
      await ctx.pushSecretsCommand(o);
      break;
    case "pull-secrets":
      await ctx.pullSecretsCommand(o);
      break;
    case "tui": {
      const { runTui } = require("./tui");
      await runTui(options);
      break;
    }
    case "help":
    case "--help":
    case "-h":
    case undefined:
      printHelp();
      break;
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

module.exports = {
  run,
  withCliIo,
};
