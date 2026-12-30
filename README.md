# Duped

Find files with numbered filename suffixes, review what would be removed, and move the duplicates to Trash. Undo restores files from the most recent cleanup.

## Install

1. Run `npm ci` and `npm run build` from this repository.
2. Run `npm run install:vault -- --vault /path/to/vault` or copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/duped/` in your vault. Use your vault's configured settings folder if it differs from `.obsidian`.
3. Enable **Duped** under **Settings → Community plugins**. Requires Obsidian 1.13.0 or later.

## Use Duped

1. Run **Duped: Scan for duplicates** from the command palette or click the Duped ribbon icon.
2. Choose a folder or **Vault root**, then click **Scan folder**. The scan includes subfolders.
3. Review each duplicate and the path under **Keep**. Click **Move to Trash** to apply the cleanup.

Duped matches exact filenames and extensions after removing a trailing number. For example, `Article (2).md`, `Article 3.md`, and `Article4.md` match `Article.md` if it exists within the selected scope. A matching original can be anywhere in that scope. Duped compares names only, so review numbered titles you intended to keep.

Under **Settings → Duped**, choose **Obsidian Trash** (the default) or **System Trash**. If the platform rejects System Trash, Duped reports the affected file as an error. Use **Dry run** for a report with no move button.

Run **Duped: Undo last cleanup** to restore the most recent cleanup to its original paths. If an original path has been reused, move the occupying file before retrying undo. A scan or dry run leaves the previous undo available.

## Recovery and privacy

Duped runs locally. It saves a recovery copy before moving each file and keeps the latest cleanup's copies in the plugin folder. Undo restores those copies, so the Trash entries can still appear in Trash afterward. A new cleanup that moves files replaces the previous recovery set. Removing the plugin folder also removes its recovery copies.

## Development

Use `npm run dev` for a watch build. Run `npm test`, `npm run lint`, and `npm run build` before installing. The source is maintained by Chris Zappa and licensed under the [MIT License](LICENSE).

## Disclaimer

Use at your own risk. Things might go sideways, hard. I'm not responsible for any data loss or damage. You have been warned.

Always back up your data. Seriously.
