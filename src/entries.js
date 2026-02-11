"use strict";

function sanitizeEntryName(input) {
  const clean = input.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "env";
}

function findByName(entries, name) {
  const normalized = sanitizeEntryName(name);
  return entries.find((entry) => entry.name === normalized) || null;
}

function filterEntries(entries, query) {
  const needle = query.toLowerCase();
  return entries.filter((entry) => {
    const fileName = (entry.payload.sourceFile || "").toLowerCase();
    const dirName = (entry.payload.sourceDir || "").toLowerCase();
    const entryName = (entry.name || "").toLowerCase();
    return fileName.includes(needle) || dirName.includes(needle) || entryName.includes(needle);
  });
}

function formatEntryLine(entry) {
  const payload = entry.payload || {};
  const sourceFile = payload.sourceFile || "(unknown-file)";
  const sourceDir = payload.sourceDir || "(unknown-dir)";
  const createdAt = payload.createdAt || "(unknown-time)";
  return `${entry.name}  file=${sourceFile} dir=${sourceDir}  (${createdAt})`;
}

module.exports = {
  sanitizeEntryName,
  findByName,
  filterEntries,
  formatEntryLine,
};
