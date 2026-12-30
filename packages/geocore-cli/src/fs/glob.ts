/**
 * Minimal glob matching for the include/exclude patterns of geocore.config.json:
 * `**` (any number of directories), `*` and `?` (within one path segment), `{a,b}` and
 * literal paths. Patterns are relative to the knowledge directory; "/" and "\" are equivalent.
 */
export function matchesGlob(relativePath: string, pattern: string): boolean {
  const file = toPosix(relativePath);
  return expandBraces(toPosix(pattern)).some((p) => globToRegExp(p).test(file));
}

/**
 * Same as matchesGlob, but errs on the side of excluding, because a file that is wrongly kept
 * ends up online:
 * - a pattern that names a directory ("drafts", "**\/drafts/") also covers everything below it;
 * - a pattern without wildcards ("notes.md", "drafts") applies at any depth. Start it with "./"
 *   to anchor it to the knowledge directory.
 */
export function matchesExclude(relativePath: string, pattern: string): boolean {
  const directory = toPosix(pattern).replace(/\/+$/, "");
  const lastSegment = directory.slice(directory.lastIndexOf("/") + 1);
  const candidates = [pattern];
  if (!/[*?]/.test(lastSegment)) candidates.push(directory, `${directory}/**`);
  if (!/[*?{]/.test(pattern) && !/^\.[\\/]/.test(pattern)) {
    candidates.push(`**/${directory}`, `**/${directory}/**`);
  }
  return candidates.some((candidate) => matchesGlob(relativePath, candidate));
}

function toPosix(value: string): string {
  return value.replace(/\\/g, "/").replace(/^(?:\.\/+)+/, "");
}

/** Expands `{a,b}` groups, nested ones included. Braces without a comma stay literal. */
function expandBraces(pattern: string): string[] {
  for (let open = pattern.indexOf("{"); open !== -1; open = pattern.indexOf("{", open + 1)) {
    const parts: string[] = [];
    let depth = 0;
    let partStart = open + 1;
    for (let i = open; i < pattern.length; i++) {
      const char = pattern[i];
      if (char === "{") depth++;
      else if (char === "," && depth === 1) {
        parts.push(pattern.slice(partStart, i));
        partStart = i + 1;
      } else if (char === "}" && --depth === 0) {
        if (parts.length === 0) break;
        parts.push(pattern.slice(partStart, i));
        const before = pattern.slice(0, open);
        const after = pattern.slice(i + 1);
        return parts.flatMap((part) => expandBraces(before + part + after));
      }
    }
  }
  return [pattern];
}

function globToRegExp(pattern: string): RegExp {
  const segments = pattern.split("/").filter((s, i, all) => !(s === "**" && all[i - 1] === "**"));
  let source = "";
  segments.forEach((segment, i) => {
    const last = i === segments.length - 1;
    if (segment === "**") {
      source += last ? ".*" : "(?:[^/]+/)*";
      return;
    }
    source += segment
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*+/g, "[^/]*")
      .replace(/\?/g, "[^/]");
    if (!last) source += "/";
  });
  return new RegExp(`^${source}$`, "s");
}
