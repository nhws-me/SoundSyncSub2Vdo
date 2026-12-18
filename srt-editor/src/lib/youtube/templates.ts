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
      description: nextDesc,
      tags: tagList.join(", "),
    };
  }

  return {
    orientation,
    description: desc || title.trim(),
    tags: tagList.join(", "),
  };
}
