"use strict";

const readline = require("node:readline");

function promptLine(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptWithDefault(label, defaultValue) {
  if (!process.stdin.isTTY) {
    return promptLine(`${label} [${defaultValue}]: `).then((answer) => answer || defaultValue);
  }

  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.setPrompt(`${label}: `);
    rl.prompt();
    rl.write(defaultValue);
    rl.once("line", (line) => {
      rl.close();
      const answer = line.trim();
      resolve(answer || defaultValue);
    });
  });
}

function promptSecret(question) {
  if (!process.stdin.isTTY) {
    throw new Error("Interactive secret prompt requires a TTY.");
  }

  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    let wrotePrompt = false;
    rl.stdoutMuted = true;
    rl._writeToOutput = function writeToOutput(output) {
      if (!wrotePrompt) {
        rl.output.write(output);
        wrotePrompt = true;
        return;
      }
      if (rl.stdoutMuted) {
        const isNewline = /^[\r\n]+$/.test(output);
        rl.output.write(isNewline ? output : "*");
      } else {
        rl.output.write(output);
      }
    };

    rl.question(question, (answer) => {
      rl.history = rl.history.slice(1);
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

module.exports = {
  promptLine,
  promptWithDefault,
  promptSecret,
};
