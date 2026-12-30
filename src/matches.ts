interface NamedFile {
  path: string;
  name: string;
  basename: string;
}

export interface Match<F> {
  duplicate: F;
  original: F;
}

export function findMatches<F extends NamedFile>(files: readonly F[], folder: string): Match<F>[] {
  const prefix = folder === "/" ? "" : folder + "/";
  const scoped = files.filter(file => file.path.startsWith(prefix));
  const byName = new Map<string, F>();
  const byPath = new Map(scoped.map(file => [file.path, file]));
  for (const file of scoped) {
    const previous = byName.get(file.name);
    if (!previous || file.path < previous.path) byName.set(file.name, file);
  }

  const matches: Match<F>[] = [];
  for (const duplicate of scoped) {
    const base = duplicate.basename.replace(/[ \t]*(?:\([0-9]+\)|[0-9]+)$/, "");
    if (!base || base === duplicate.basename) continue;
    const originalName = base + duplicate.name.slice(duplicate.basename.length);
    const parent = duplicate.path.slice(0, -duplicate.name.length);
    const original = byPath.get(parent + originalName) ?? byName.get(originalName);
    if (original) matches.push({ duplicate, original });
  }

  const originals = new Map(matches.map(match => [match.duplicate.path, match.original]));
  for (const match of matches) {
    let survivor: F | undefined;
    while ((survivor = originals.get(match.original.path))) match.original = survivor;
  }
  return matches.sort((a, b) => a.duplicate.path.localeCompare(b.duplicate.path));
}
