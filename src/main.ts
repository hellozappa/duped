import { Notice, Plugin, PluginSettingTab, TFile, TFolder, type DataWriteOptions, type SettingDefinitionItem } from "obsidian";
import { FolderPicker, ReportDialog, folderLabel } from "./dialogs";
import { findMatches } from "./matches";
import { describeError, Recovery, type Outcome } from "./recovery";

interface DupedSettings {
  dryRun: boolean;
  trash: "vault" | "system";
}

const defaults: DupedSettings = { dryRun: false, trash: "vault" };

function fileAtScan(file: TFile) {
  return {
    path: file.path,
    file,
    size: file.stat.size,
    ctime: file.stat.ctime,
    mtime: file.stat.mtime,
  };
}

export default class Duped extends Plugin {
  settings = { ...defaults };
  private recovery!: Recovery;
  private busy = false;
  private folderPicker: FolderPicker | undefined;
  private settingsWrite = Promise.resolve();

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    const data = typeof saved === "object" && saved !== null ? saved : {};
    this.settings = {
      dryRun: "dryRun" in data && data.dryRun === true,
      trash: "trash" in data && data.trash === "system" ? "system" : defaults.trash,
    };
    this.recovery = new Recovery(this.app.vault.adapter, this.app.vault.configDir + "/plugins/" + this.manifest.id + "/recovery");
    this.register(() => this.folderPicker?.close());
    this.addRibbonIcon("files", "Duped: Scan for duplicates", () => this.pickFolder());
    this.addCommand({ id: "scan", name: "Scan for duplicates", callback: () => this.pickFolder() });
    this.addCommand({ id: "undo", name: "Undo last cleanup", callback: () => this.undo() });
    this.addSettingTab(new DupedSettingsTab(this));
  }

  updateSettings(changes: Partial<DupedSettings>): Promise<void> {
    const next = { ...this.settings, ...changes };
    this.settings = next;
    this.settingsWrite = this.settingsWrite.catch(() => undefined).then(() => this.saveData(next));
    return this.settingsWrite.catch((error: unknown) => {
      new Notice("Duped could not save settings. " + describeError(error));
    });
  }

  private pickFolder(): void {
    if (this.busy) {
      new Notice("Duped is finishing another operation.");
      return;
    }
    if (this.folderPicker) return;
    this.folderPicker = new FolderPicker(this.app, folder => this.scan(folder), () => {
      this.folderPicker = undefined;
    });
    this.folderPicker.open();
  }

  private scan(folder: TFolder): void {
    const scope = folder.isRoot() ? "Vault root" : folderLabel(folder.path);
    const { dryRun, trash } = this.settings;
    const matches = findMatches(this.app.vault.getFiles(), folder.path).map(({ duplicate, original }) => ({
      duplicate: fileAtScan(duplicate),
      original: { path: original.path, file: original },
    }));
    const heading = dryRun ? "Duped dry-run report" : "Review duplicates";
    const destination = trash === "system" ? "System Trash" : "Obsidian Trash";
    const action = !dryRun && matches.length ? {
      label: "Move to Trash",
      run: () => {
        if (this.settings.dryRun || this.settings.trash !== trash) {
          new Notice("Duped settings changed. Scan again to review the current settings.");
          return;
        }
        this.perform("Cleanup complete", async () => {
          const { vault } = this.app;
          const reviewed = new Map(matches.map(match => [match.duplicate.path, match]));
          return this.recovery.move(matches.map(match => ({
            path: match.duplicate.path,
            ctime: match.duplicate.ctime,
            mtime: match.duplicate.mtime,
          })), async path => {
            const match = reviewed.get(path);
            if (!match) throw new Error("File was outside the reviewed results.");
            const { duplicate, original } = match;
            const stat = await vault.adapter.stat(path);
            if (vault.getAbstractFileByPath(path) !== duplicate.file ||
                stat?.type !== "file" || stat.mtime !== duplicate.mtime || stat.size !== duplicate.size) {
              throw new Error("File changed since the scan. Scan again to review it.");
            }
            if (vault.getAbstractFileByPath(original.path) !== original.file ||
                (await vault.adapter.stat(original.path))?.type !== "file") {
              throw new Error("The matching original moved or disappeared.");
            }
          }, async path => {
            if (trash === "system") {
              if (!await vault.adapter.trashSystem(path)) {
                throw new Error("System Trash is unavailable for this file.");
              }
            } else {
              const file = vault.getAbstractFileByPath(path);
              if (!(file instanceof TFile)) throw new Error("File disappeared before cleanup.");
              // Duped has an explicit destination independent of the vault preference.
              await vault.trash(file, false);
            }
          });
        }, count => count + " moved to " + destination + ".", true);
      },
    } : undefined;
    const message = matches.length + (matches.length === 1 ? " duplicate in " : " duplicates in ") + scope + ". " +
      (dryRun ? "Dry run. No files were moved." : action ? "Destination: " + destination + "." : "");
    new ReportDialog(this.app, heading, message.trimEnd(), matches, action).open();
  }

  private undo(): void {
    this.perform("Undo last cleanup", () => this.recovery.undo(async (path, bytes, times: DataWriteOptions) => {
      const { vault } = this.app;
      const parts = path.split("/");
      parts.pop();
      let parent = "";
      for (const part of parts) {
        parent = parent ? parent + "/" + part : part;
        const folder = await vault.adapter.stat(parent);
        if (!folder) await vault.createFolder(parent);
        else if (folder.type !== "folder") throw new Error("A file occupies the original folder path.");
      }
      if (await vault.adapter.exists(path)) throw new Error("Original path is occupied.");
      await vault.createBinary(path, bytes, times);
    }), (count, issues) => count || issues.length ? count + " restored." : "There are no files to restore.");
  }

  private perform(
    title: string,
    operation: () => Promise<Outcome>,
    message: (count: number, issues: string[]) => string,
    offerUndo = false,
  ): void {
    if (this.busy) {
      new Notice("Duped is finishing another operation.");
      return;
    }
    this.busy = true;
    void operation().then(({ count, issues }) => {
      const undo = offerUndo && (count || issues.length)
        ? { label: "Undo last cleanup", run: () => this.undo() }
        : undefined;
      new ReportDialog(this.app, title, message(count, issues), issues, undo).open();
    }).catch((error: unknown) => {
      new Notice("Duped could not finish. " + describeError(error));
    }).finally(() => {
      this.busy = false;
    });
  }
}

class DupedSettingsTab extends PluginSettingTab {
  constructor(private readonly plugin: Duped) {
    super(plugin.app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: "Trash destination",
        desc: "Choose where confirmed duplicates are moved.",
        control: {
          type: "dropdown",
          key: "trash",
          options: { vault: "Obsidian Trash", system: "System Trash" },
          defaultValue: defaults.trash,
        },
      },
      {
        name: "Dry run",
        desc: "Show the findings report without moving files.",
        control: { type: "toggle", key: "dryRun", defaultValue: defaults.dryRun },
      },
    ];
  }

  setControlValue(key: string, value: unknown): void | Promise<void> {
    if (key === "dryRun") return this.plugin.updateSettings({ dryRun: value === true });
    if (key === "trash") return this.plugin.updateSettings({ trash: value === "system" ? "system" : "vault" });
  }
}
