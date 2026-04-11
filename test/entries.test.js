const test = require("node:test");
const assert = require("node:assert/strict");

const { sanitizeEntryName, filterEntries, formatEntryLine } = require("@vault/core").entries;

test("sanitizeEntryName normalizes unsupported characters", () => {
  assert.equal(sanitizeEntryName(" my env file "), "my-env-file");
});

test("filterEntries matches file, dir, and entry name", () => {
  const entries = [
    {
      name: "payments",
      payload: { sourceFile: ".env", sourceDir: "payments-api", createdAt: "2026-02-11T00:00:00Z" },
    },
    {
      name: "marketing",
      payload: { sourceFile: "secrets.txt", sourceDir: "site", createdAt: "2026-02-11T00:00:00Z" },
    },
  ];

  assert.equal(filterEntries(entries, "payments-api").length, 1);
  assert.equal(filterEntries(entries, "secrets.txt").length, 1);
  assert.equal(filterEntries(entries, "marketing").length, 1);
});

test("formatEntryLine includes source file and folder", () => {
  const line = formatEntryLine({
    name: "demo",
    payload: { sourceFile: ".env", sourceDir: "repo", createdAt: "2026-02-11T00:00:00Z" },
  });
  assert.match(line, /file=\.env/);
  assert.match(line, /dir=repo/);
});
