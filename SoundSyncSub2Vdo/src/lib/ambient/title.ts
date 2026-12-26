export type TitleRuleMode =
  | "full"
  | "strip-prefix"
  | "parentheses"
  | "strip-parentheses"
  | "after-delimiter";

export function normalizeMultilineTitle(title: string): string {
  return title
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

export function flattenSingleLineTitle(title: string): string {
  return title
    .replace(/\r\n?/g, "\n")
    .replace(/\n+/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function stripEpisodePrefix(title: string): string {
  return title
    .replace(/\r\n?/g, "\n")
    .replace(
      /^[ \t]*(?:EP(?:ISODE)?|ตอนที่|กัณฑ์ที่)[ ._-]*[0-9๐-๙]{1,4}\b[ \t]*[-_.:–—]*[ \t]*/i,
      "",
    )
    .replace(/^[ \t]*[0-9๐-๙]{1,4}[ \t]*[._\-–—:]+[ \t]*/, "")
    .trim();
}

export function formatEpisodeTitle(
  rawTitle: string,
  mode: TitleRuleMode,
  delimiter = "",
): string {
  const trimmed = rawTitle.replace(/\r\n?/g, "\n").trim();
  if (!trimmed || mode === "full") return trimmed;

  if (mode === "strip-prefix") {
    return stripEpisodePrefix(trimmed);
  }

  if (mode === "parentheses") {
    const match = trimmed.match(/\(([^()]+)\)/);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
    return stripEpisodePrefix(trimmed);
  }

  if (mode === "strip-parentheses") {
    const withoutParens = trimmed
      .replace(/[ \t]*\([^()]*\)[ \t]*/g, " ")
      .split("\n")
      .map((line) => line.trim())
      .join("\n")
      .trim();
    return stripEpisodePrefix(withoutParens);
  }

  if (mode === "after-delimiter") {
    const delim = delimiter.trim();
    if (delim) {
      const idx = trimmed.indexOf(delim);
      if (idx !== -1) {
        const after = trimmed.slice(idx + delim.length).trim();
        if (after) return after;
      }
    }
    return stripEpisodePrefix(trimmed);
  }

  return trimmed;
}

export function resolveAspectEpisodeTitle(
  mainFormattedTitle: string,
  aspectOverride?: string,
): string {
  const custom = (aspectOverride ?? "").replace(/\r\n?/g, "\n").trim();
  if (custom) return custom;
  return mainFormattedTitle.replace(/\r\n?/g, "\n").trim();
}

export function sanitizeOutputBaseName(name: string): string {
  return flattenSingleLineTitle(name).replace(/[\\/:*?"<>|]/g, "_");
}

/**
 * Resolve the output base filename for both single-file and batch renders.
 * Matches the single-mode convention: `<formattedTitle> (<origBase>)` when the
 * formatted title differs from the original base name.
 */
export function buildVideoOutputName(
  origBase: string,
  formattedTitle: string,
  fallbackTitle = "",
): string {
  const base = origBase.trim();
  const customTitle = sanitizeOutputBaseName(formattedTitle || fallbackTitle);
  return customTitle && customTitle !== base
    ? `${customTitle} (${base})`
    : base;
}
