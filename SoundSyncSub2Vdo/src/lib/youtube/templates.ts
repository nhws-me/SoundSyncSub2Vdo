export const YOUTUBE_MAX_DESCRIPTION_CHARS = 5000;
export const YOUTUBE_MAX_TITLE_CHARS = 100;

export interface ResolveYouTubeUploadTitleInput {
  filePath: string;
  origStem?: string;
  renderedTitle?: string;
  isBatchFile?: boolean;
}

/**
 * Derive a clean single-line YouTube upload title (max 100 chars) from the
 * available metadata, falling back to the output file stem.
 */
export function resolveYouTubeUploadTitle({
  filePath,
  origStem = "",
  renderedTitle = "",
  isBatchFile = false,
}: ResolveYouTubeUploadTitleInput): string {
  const cleanLine = (value: string) =>
    value
      .replace(/\r\n?/g, "\n")
      .replace(/\n+/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .trim();

  const fileName = filePath.split(/[\\/]/).pop() ?? filePath;
  const stem = fileName.replace(/\.[^.]+$/, "").trim();
  const candidate = isBatchFile
    ? cleanLine(origStem) || cleanLine(renderedTitle) || stem
    : cleanLine(renderedTitle) || cleanLine(origStem) || stem;

  return candidate.slice(0, YOUTUBE_MAX_TITLE_CHARS).trim();
}

export interface ResolveCompletedVideoYouTubeTitleInput {
  filePath: string;
  /** Recorded transformed/custom title for a batch-rendered output file. */
  batchTitle?: string;
  /** Single-file mode transformed title from VideoTab. */
  renderedTitle?: string;
  /** Single-file mode raw form title from VideoTab. */
  formTitle?: string;
  /** Original single-file audio stem (used to check if form title was customized). */
  origStem?: string;
  /** True when the completed render came from a batch queue. */
  isBatchResult?: boolean;
}

/**
 * Derive the YouTube upload title for a rendered video in `RenderCompleteModal`
 * (both single-file modal and "Queue All").
 *
 * - For batch renders, always prefer the episode's recorded `batchTitle` (which
 *   already has `videoTitleMode`/`videoTitleDelimiter` or `customTitle` applied)
 *   even though the `.mp4` filename keeps the original audio stem.
 * - For single-file renders, preserve manual `renderedTitle`/`formTitle` overrides.
 */
export function resolveCompletedVideoYouTubeTitle({
  filePath,
  batchTitle = "",
  renderedTitle = "",
  formTitle = "",
  origStem = "",
  isBatchResult = false,
}: ResolveCompletedVideoYouTubeTitleInput): string {
  const cleanLine = (value: string) =>
    value
      .replace(/\r\n?/g, "\n")
      .replace(/\n+/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .trim();

  const recordedBatch = cleanLine(batchTitle);
  if (recordedBatch) {
    return recordedBatch.slice(0, YOUTUBE_MAX_TITLE_CHARS).trim();
  }

  const fileName = filePath.split(/[\\/]/).pop() ?? filePath;
  const stem = fileName
    .replace(/\.[^.]+$/, "")
    .replace(/_(16x9|1x1|9x16)$/i, "")
    .trim();

  if (isBatchResult) {
    return cleanLine(stem).slice(0, YOUTUBE_MAX_TITLE_CHARS).trim();
  }

  const escapedOrig = origStem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stemWithoutOrig = origStem
    ? stem.replace(new RegExp(`\\s*\\(${escapedOrig}\\)$`), "").trim()
    : stem;

  const preferred =
    renderedTitle && renderedTitle !== origStem
      ? renderedTitle
      : formTitle && formTitle !== origStem
        ? formTitle
        : stemWithoutOrig || stem;

  return cleanLine(preferred).slice(0, YOUTUBE_MAX_TITLE_CHARS).trim();
}

/**
 * Truncate a YouTube video description so it never exceeds `maxChars` (5,000),
 * preferring a clean newline or word boundary when trimming.
 */
export function truncateYouTubeDescription(
  text: string,
  maxChars = YOUTUBE_MAX_DESCRIPTION_CHARS,
): string {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (maxChars <= 0) return "";
  if (normalized.length <= maxChars) return normalized;
  if (maxChars === 1) return normalized.slice(0, 1);

  const limit = maxChars - 1;
  const slice = normalized.slice(0, limit);
  const minBreak = Math.floor(limit * 0.5);
  const lastNewline = slice.lastIndexOf("\n");
  const lastSpace = slice.lastIndexOf(" ");
  const breakAt = Math.max(lastNewline, lastSpace);
  const head = (breakAt >= minBreak ? slice.slice(0, breakAt) : slice).trimEnd();
  return `${head}…`;
}

/**
 * Build a YouTube description from `.txt` transcript text (preferred) or
 * subtitle block texts, optionally prefixed by `baseDescription`, and
 * automatically truncated to `maxChars` (default 5,000).
 */
export function buildTranscriptDescription(
  transcript: string,
  blockTexts: string[],
  baseDescription = "",
  maxChars = YOUTUBE_MAX_DESCRIPTION_CHARS,
): string {
  const cleanTranscript = transcript.replace(/\r\n?/g, "\n").trim();
  const body =
    cleanTranscript ||
    blockTexts
      .map((t) => t.trim())
      .filter(Boolean)
      .join("\n");
  const combined = [baseDescription.trim(), body].filter(Boolean).join("\n\n");
  return truncateYouTubeDescription(combined, maxChars);
}

export type VideoOrientation = "16:9" | "1:1" | "9:16";

export function detectOrientationFromPath(filePath: string): VideoOrientation {
  const lower = filePath.toLowerCase();
  if (lower.includes("_9x16") || lower.includes("9x16") || lower.includes("vertical")) {
    return "9:16";
  }
  if (lower.includes("_1x1") || lower.includes("1x1") || lower.includes("short")) {
    return "1:1";
  }
  return "16:9";
}

export interface YouTubeTemplateResult {
  orientation: VideoOrientation;
  description: string;
  tags: string;
}

export function buildYouTubeTemplate(
  filePath: string,
  title: string,
  baseDescription: string,
  baseTags: string,
): YouTubeTemplateResult {
  const orientation = detectOrientationFromPath(filePath);
  const desc = baseDescription.trim();
  const tagList = baseTags
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (orientation === "9:16") {
    const hasShortsTag = /#shorts\b/i.test(desc);
    const nextDesc = hasShortsTag
      ? desc
      : [desc || title.trim(), "#Shorts #ธรรมะ"].filter(Boolean).join("\n\n");
    if (!tagList.some((t) => t.toLowerCase() === "shorts")) {
      tagList.push("Shorts");
    }
    return {
      orientation,
      description: truncateYouTubeDescription(nextDesc),
      tags: tagList.join(", "),
    };
  }

  return {
    orientation,
    description: truncateYouTubeDescription(desc || title.trim()),
    tags: tagList.join(", "),
  };
}
