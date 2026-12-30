import * as path from "path";

/**
 * True when target (relative to base, or absolute) is base itself or lies inside it.
 * Compares path segments, so "/site/out-evil" is not inside "/site/out".
 */
export function isSafePath(base: string, target: string): boolean {
  const resolvedBase = path.resolve(base);
  const relative = path.relative(resolvedBase, path.resolve(resolvedBase, target));
  // On Windows, path.relative returns an absolute path when the drives differ.
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}
