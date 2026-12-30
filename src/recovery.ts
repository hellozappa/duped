import type { DataAdapter, DataWriteOptions } from "obsidian";

type Storage = Pick<DataAdapter, "exists" | "mkdir" | "list" | "read" | "write" |
  "readBinary" | "writeBinary" | "remove" | "rmdir">;

interface Snapshot {
  path: string;
  ctime: number;
  mtime: number;
}

export interface Outcome {
  count: number;
  issues: string[];
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readSnapshot(raw: string): Snapshot {
  const entry: unknown = JSON.parse(raw);
  if (typeof entry !== "object" || entry === null ||
      !("path" in entry) || typeof entry.path !== "string" ||
      entry.path.split("/").some(part => !part || part === "." || part === "..") ||
      !("ctime" in entry) || typeof entry.ctime !== "number" ||
      !("mtime" in entry) || typeof entry.mtime !== "number") {
    throw new Error("Invalid Duped recovery record.");
  }
  return { path: entry.path, ctime: entry.ctime, mtime: entry.mtime };
}

export class Recovery {
  private readonly storage: Storage;
  private readonly directory: string;

  constructor(storage: Storage, directory: string) {
    this.storage = storage;
    this.directory = directory;
  }

  private async runs(): Promise<string[]> {
    if (!await this.storage.exists(this.directory)) return [];
    const { folders } = await this.storage.list(this.directory);
    return folders.filter(path => /\/run-\d+-[0-9a-f-]+$/.test(path)).sort().reverse();
  }

  async move(
    files: readonly Snapshot[],
    check: (path: string) => Promise<void>,
    trash: (path: string) => Promise<void>,
  ): Promise<Outcome> {
    const olderRuns = await this.runs();
    if (!await this.storage.exists(this.directory)) await this.storage.mkdir(this.directory);
    const lastTimestamp = Number(olderRuns[0]?.split("/").pop()?.split("-")[1] ?? 0);
    const timestamp = Math.max(Date.now(), lastTimestamp + 1);
    const run = this.directory + "/run-" + timestamp + "-" + crypto.randomUUID();
    await this.storage.mkdir(run);
    const outcome: Outcome = { count: 0, issues: [] };
    let hasRecovery = false;

    for (const [index, file] of files.entries()) {
      const stem = run + "/" + index;
      let journaled = false;
      let trashReturned = false;
      try {
        await check(file.path);
        const bytes = await this.storage.readBinary(file.path);
        await this.storage.writeBinary(stem + ".bin", bytes);
        await check(file.path);
        await this.storage.write(stem + ".json", JSON.stringify(file));
        journaled = true;
        await check(file.path);
        await trash(file.path);
        trashReturned = true;
        if (await this.storage.exists(file.path)) throw new Error("File is still at its original path.");
        outcome.count++;
        hasRecovery = true;
      } catch (error) {
        outcome.issues.push(file.path + " — " + describeError(error));
        if (journaled) {
          try {
            // Keep the entry if Trash removed the source before returning an error.
            if (!trashReturned && await this.storage.exists(file.path)) {
              await this.storage.remove(stem + ".json");
            } else {
              hasRecovery = true;
            }
          } catch (cleanupError) {
            hasRecovery = true;
            outcome.issues.push(file.path + " — " + describeError(cleanupError));
          }
        }
      }
    }

    const expired = hasRecovery ? olderRuns : [run];
    for (const path of expired) {
      try {
        await this.storage.rmdir(path, true);
      } catch (error) {
        outcome.issues.push("Could not clear recovery storage " + path + " — " + describeError(error));
      }
    }
    return outcome;
  }

  async undo(
    restore: (path: string, bytes: ArrayBuffer, times: DataWriteOptions) => Promise<void>,
  ): Promise<Outcome> {
    const outcome: Outcome = { count: 0, issues: [] };
    const [run] = await this.runs();
    if (!run) return outcome;
    const { files } = await this.storage.list(run);
    for (const record of files.filter(path => /\/\d+\.json$/.test(path))) {
      let label = record;
      try {
        const { path, ctime, mtime } = readSnapshot(await this.storage.read(record));
        label = path;
        if (await this.storage.exists(path)) throw new Error("Original path is occupied.");
        const backup = record.replace(/\.json$/, ".bin");
        const bytes = await this.storage.readBinary(backup);
        await restore(path, bytes, { ctime, mtime });
        outcome.count++;
        await this.storage.remove(record);
        await this.storage.remove(backup);
      } catch (error) {
        outcome.issues.push(label + " — " + describeError(error));
      }
    }
    return outcome;
  }
}
