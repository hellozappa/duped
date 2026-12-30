import { Modal, TFolder, type App } from "obsidian";
import type { Match } from "./matches";

export function folderLabel(path: string): string {
  return path.split("/").map(segment => {
    const trimmed = segment.trim();
    if (segment === trimmed) return segment;
    const leading = segment.length - segment.trimStart().length;
    const trailing = segment.length - segment.trimEnd().length;
    if (!trimmed) return JSON.stringify(segment);
    if (leading && trailing) return trimmed + " (leading and trailing whitespace)";
    if (leading) return trimmed + " (leading whitespace)";
    if (segment === trimmed + " ") return trimmed + " (trailing space)";
    return trimmed + " (trailing whitespace)";
  }).join("/");
}

export class FolderPicker extends Modal {
  private selectedFolder = this.app.vault.getRoot();
  private selectedButton: HTMLButtonElement | undefined;

  constructor(
    app: App,
    private readonly onPick: (folder: TFolder) => void,
    private readonly onDismiss: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Scan for duplicates");
    this.contentEl.createEl("p", { text: "Choose a folder. The scan includes its subfolders." });
    const tree = this.contentEl.createDiv({ cls: "duped-tree" });
    const selected = this.contentEl.createEl("p", { text: "Selected: Vault root" });
    selected.setAttr("aria-live", "polite");
    this.addFolder(tree, this.selectedFolder, selected, true);
    const actions = this.contentEl.createDiv({ cls: "modal-button-container" });
    actions.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    actions.createEl("button", { text: "Scan folder", cls: "mod-cta" }).onclick = () => {
      this.close();
      this.onPick(this.selectedFolder);
    };
  }

  private addFolder(container: HTMLElement, folder: TFolder, selected: HTMLElement, root = false): void {
    const foldersByPath = new Map<string, TFolder>();
    for (const child of folder.children) {
      if (child instanceof TFolder) foldersByPath.set(child.path, child);
    }
    const children = [...foldersByPath.values()].sort((a, b) => a.name.localeCompare(b.name));
    const row = container.createDiv({ cls: "duped-folder-row" });
    const name = root ? "Vault root" : folderLabel(folder.name);
    const branch = row.createDiv({ cls: "duped-folder-toggle" });
    const button = row.createEl("button", { text: name, cls: "duped-folder-name" });
    button.setAttr("aria-pressed", String(root));
    button.title = root ? name : folderLabel(folder.path);
    if (root) this.selectedButton = button;
    button.onclick = () => {
      this.selectedButton?.setAttr("aria-pressed", "false");
      this.selectedButton = button;
      this.selectedFolder = folder;
      button.setAttr("aria-pressed", "true");
      selected.setText("Selected: " + (root ? name : folderLabel(folder.path)));
    };

    if (children.length === 0) return;
    const toggle = branch.createEl("button");
    const nesting = container.createDiv({ cls: "duped-folder-children" });
    let expanded = root;
    let rendered = false;
    const update = () => {
      toggle.setText(expanded ? "▾" : "▸");
      toggle.setAttr("aria-expanded", String(expanded));
      toggle.setAttr("aria-label", (expanded ? "Collapse " : "Expand ") + name);
      nesting.hidden = !expanded;
      if (expanded && !rendered) {
        rendered = true;
        for (const child of children) this.addFolder(nesting, child, selected);
      }
    };
    toggle.onclick = () => {
      expanded = !expanded;
      update();
    };
    update();
  }

  onClose(): void {
    this.contentEl.empty();
    this.onDismiss();
  }
}

export class ReportDialog extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly message: string,
    private readonly items: readonly string[] | readonly Match<{ path: string }>[],
    private readonly action?: { label: string; run: () => void },
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.heading);
    this.contentEl.createEl("p", { text: this.message });
    if (this.items.length) {
      const list = this.contentEl.createEl("ul", { cls: "duped-results" });
      for (const item of this.items) {
        const row = list.createEl("li");
        if (typeof item === "string") {
          row.setText(item);
        } else {
          row.createDiv({ text: item.duplicate.path });
          row.createDiv({ text: "Keep: " + item.original.path, cls: "duped-original" });
        }
      }
    }
    const actions = this.contentEl.createDiv({ cls: "modal-button-container" });
    actions.createEl("button", { text: "Close" }).onclick = () => this.close();
    if (this.action) {
      const action = this.action;
      actions.createEl("button", { text: action.label, cls: "mod-cta" }).onclick = () => {
        this.close();
        action.run();
      };
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
