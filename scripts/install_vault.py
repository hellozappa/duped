"""Install the existing Duped build into an explicitly selected vault."""

import argparse
import json
from pathlib import Path
import shutil
from datetime import datetime, timezone


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vault", required=True, type=Path)
    parser.add_argument("--config-dir", default=".obsidian")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    source = Path(__file__).resolve().parents[1]
    assets = ("main.js", "manifest.json", "styles.css")
    for name in assets:
        if not (source / name).is_file():
            parser.error(f"Missing {name}. Run npm run build first.")

    vault = args.vault.resolve()
    config = (vault / args.config_dir).resolve()
    if config.parent != vault or not config.is_dir():
        parser.error(f"Expected an existing vault settings directory at {config}.")

    plugin_id = json.loads((source / "manifest.json").read_text())["id"]
    target = config / "plugins" / plugin_id
    if args.dry_run:
        print(f"Would install {', '.join(assets)} into {target}")
        return

    existing = [name for name in assets if (target / name).is_file()]
    if existing:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        backup = config / f"{plugin_id}-backups" / stamp
        backup.mkdir(parents=True)
        for name in existing:
            shutil.copy2(target / name, backup / name)
        print(f"Backed up existing runtime assets in {backup}")

    target.mkdir(parents=True, exist_ok=True)
    for name in assets:
        shutil.copy2(source / name, target / name)
        if (source / name).read_bytes() != (target / name).read_bytes():
            raise RuntimeError(f"Installed asset differs from build: {name}")
    print(f"Installed and verified {', '.join(assets)} in {target}")


if __name__ == "__main__":
    main()
