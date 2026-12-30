import type { LoaderDiagnostic } from "@mormo_mossaab/geocore";
import { red, yellow } from "./terminal-colors.js";

/** The loader messages worth showing: errors and warnings, not the informative ones. */
export function relevantLoaderDiagnostics(diagnostics: LoaderDiagnostic[]): LoaderDiagnostic[] {
  return diagnostics.filter((d) => d.severity !== "info");
}

export function formatLoaderDiagnostic(diagnostic: LoaderDiagnostic): string {
  const { severity, code, message, sourcePath, inputId } = diagnostic;
  const label = severity === "warning" ? yellow(severity) : red(severity);
  const origin = sourcePath ?? inputId;
  return `[${label}] ${code} — ${message}${origin ? ` (${origin})` : ""}`;
}
