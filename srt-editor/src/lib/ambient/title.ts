export type TitleRuleMode =
  | "full"
  | "strip-prefix"
  | "parentheses"
  | "strip-parentheses"
  | "after-delimiter";

export function stripEpisodePrefix(title: string): string {
  return title
    .replace(
      /^\s*(?:EP(?:ISODE)?|ตอนที่|กัณฑ์ที่)[ ._-]*[0-9๐-๙]{1,4}\b\s*[-_.:–—]*\s*/i,
      "",
    )
    .replace(/^\s*[0-9๐-๙]{1,4}\s*[._\-–—:]+\s*/, "")
    .trim();
}

export function formatEpisodeTitle(
  rawTitle: string,
  mode: TitleRuleMode,
  delimiter = "",
): string {
  const trimmed = rawTitle.trim();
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
    const withoutParens = trimmed.replace(/\s*\([^()]*\)\s*/g, " ").trim();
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
