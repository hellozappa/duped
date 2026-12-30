import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findMatches } from "../src/matches.ts";
import { Recovery } from "../src/recovery.ts";

function files(...paths) {
  return paths.map(path => {
    const name = path.split("/").at(-1);
    return { path, name, basename: name.replace(/\.[^.]+$/, "") };
  });
}

test("matches all suffix forms in scope and keeps originals across subfolders", () => {
  const results = findMatches(files(
    "Library/Article.md", "Library/Sub/Article (2).md", "Library/Sub/Article 3.md",
    "Library/Article4.md", "Library/Article (15).md", "Library/Article 3 (9).md",
    "Library/Article (2).pdf", "Library/Orphan 2.md", "Orphan.md", "Library extras/Article 5.md",
    "Library/Article .md", "Library/article 2.md",
  ), "Library");
  assert.deepEqual(results.map(({ duplicate }) => duplicate.path).sort(), [
    "Library/Article (15).md", "Library/Article 3 (9).md", "Library/Article4.md",
    "Library/Sub/Article (2).md", "Library/Sub/Article 3.md",
  ].sort());
  assert.ok(results.every(({ original }) => original.path === "Library/Article.md"));
});

test("root includes every folder and prefers an original in the same folder", () => {
  const results = findMatches(files(
    "A/Title.md", "B/Title.md", "B/Title(2).md", "C/Title 9.md", "Title10.md",
  ), "/");
  assert.deepEqual(results.map(({ duplicate, original }) => [duplicate.path, original.path]), [
    ["B/Title(2).md", "B/Title.md"],
    ["C/Title 9.md", "A/Title.md"],
    ["Title10.md", "A/Title.md"],
  ]);
});

async function setup(context) {
  const root = await mkdtemp(join(tmpdir(), "duped-test-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const at = path => join(root, path);
  const adapter = {
    exists: async path => stat(at(path)).then(() => true, error => {
      if (error.code === "ENOENT") return false;
      throw error;
    }),
    mkdir: path => mkdir(at(path)),
    list: async path => {
      const entries = await readdir(at(path), { withFileTypes: true });
      return {
        files: entries.filter(entry => entry.isFile()).map(entry => path + "/" + entry.name),
        folders: entries.filter(entry => entry.isDirectory()).map(entry => path + "/" + entry.name),
      };
    },
    read: path => readFile(at(path), "utf8"),
    write: (path, text) => writeFile(at(path), text),
    readBinary: async path => Uint8Array.from(await readFile(at(path))).buffer,
    writeBinary: (path, bytes) => writeFile(at(path), new Uint8Array(bytes)),
    remove: path => rm(at(path)),
    rmdir: path => rm(at(path), { recursive: true }),
  };
  const recovery = new Recovery(adapter, "recovery");
  const add = async (path, bytes) => {
    await adapter.writeBinary(path, bytes);
    return { path, ctime: 1, mtime: 2 };
  };
  const restore = (path, bytes) => writeFile(at(path), new Uint8Array(bytes), { flag: "wx" });
  return { adapter, recovery, add, restore };
}

test("undo restores binary bytes after restart and never replaces an occupied path", async context => {
  const { adapter, recovery, add, restore } = await setup(context);
  const bytes = Uint8Array.of(0, 255, 128).buffer;
  const file = await add("attachment 2.png", bytes);
  const moved = await recovery.move([file], async () => {}, async path => {
    const { folders } = await adapter.list("recovery");
    const saved = await adapter.readBinary(folders[0] + "/0.bin");
    assert.deepEqual(saved, bytes);
    await adapter.remove(path);
  });
  assert.deepEqual(moved, { count: 1, issues: [] });

  await adapter.write(file.path, "replacement");
  const reloaded = new Recovery(adapter, "recovery");
  assert.match((await reloaded.undo(restore)).issues[0], /path is occupied/);
  assert.equal(await adapter.read(file.path), "replacement");
  await adapter.remove(file.path);
  assert.deepEqual(await reloaded.undo(restore), { count: 1, issues: [] });
  assert.deepEqual(await adapter.readBinary(file.path), bytes);
  assert.deepEqual(await reloaded.undo(restore), { count: 0, issues: [] });
});

test("a failed second cleanup preserves the last successful run for undo", async context => {
  const { adapter, recovery, add, restore } = await setup(context);
  const first = await add("first 2.md", Uint8Array.of(1).buffer);
  const second = await add("second 2.md", Uint8Array.of(2).buffer);
  await recovery.move([first], async () => {}, adapter.remove);
  const failed = await recovery.move([second], async () => {}, async () => {
    throw new Error("Trash unavailable");
  });
  assert.equal(failed.count, 0);
  assert.match(failed.issues[0], /Trash unavailable/);
  assert.ok(await adapter.exists(second.path));
  assert.equal((await recovery.undo(restore)).count, 1);
  assert.ok(await adapter.exists(first.path));
});

test("a later successful cleanup replaces the previous undo set", async context => {
  const { adapter, recovery, add, restore } = await setup(context);
  const first = await add("first 2.md", Uint8Array.of(1).buffer);
  const second = await add("second 2.md", Uint8Array.of(2).buffer);
  await recovery.move([first], async () => {}, adapter.remove);
  await recovery.move([second], async () => {}, adapter.remove);
  assert.deepEqual(await recovery.undo(restore), { count: 1, issues: [] });
  assert.equal(await adapter.exists(first.path), false);
  assert.ok(await adapter.exists(second.path));
});
