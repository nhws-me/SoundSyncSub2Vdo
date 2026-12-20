import { describe, expect, it } from "vitest";
import {
  buildVideoOutputName,
  formatEpisodeTitle,
  sanitizeOutputBaseName,
  stripEpisodePrefix,
} from "./title";

describe("stripEpisodePrefix", () => {
  it("removes a leading episode number and keeps the title", () => {
    expect(stripEpisodePrefix("EP.001 - The Middle Way")).toBe("The Middle Way");
    expect(stripEpisodePrefix("Episode 12: ธรรมะ")).toBe("ธรรมะ");
  });

  it("leaves titles without a leading episode number unchanged", () => {
    expect(stripEpisodePrefix("The Middle Way")).toBe("The Middle Way");
  });
});

describe("formatEpisodeTitle", () => {
  it("applies strip-prefix mode", () => {
    expect(formatEpisodeTitle("EP.001 - The Middle Way", "strip-prefix")).toBe(
      "The Middle Way",
    );
  });

  it("keeps full title in full mode", () => {
    expect(formatEpisodeTitle("EP.001 - The Middle Way", "full")).toBe(
      "EP.001 - The Middle Way",
    );
  });
});

describe("sanitizeOutputBaseName", () => {
  it("replaces illegal path characters with underscores", () => {
    expect(sanitizeOutputBaseName('EP:01 / A*B? "C" <D> | E')).toBe(
      "EP_01 _ A_B_ _C_ _D_ _ E",
    );
  });
});

describe("buildVideoOutputName", () => {
  it("prepends formatted title in parentheses format when it differs from origBase", () => {
    const stem = "EP.001 - The Middle Way";
    const formatted = formatEpisodeTitle(stem, "strip-prefix");
    expect(buildVideoOutputName(stem, formatted, stem)).toBe(
      "The Middle Way (EP.001 - The Middle Way)",
    );
  });

  it("keeps origBase when formatted title matches origBase", () => {
    const stem = "EP.001 - The Middle Way";
    expect(buildVideoOutputName(stem, stem, stem)).toBe(stem);
  });

  it("uses fallbackTitle when formattedTitle is empty", () => {
    expect(buildVideoOutputName("raw-name", "", "Custom: Title")).toBe(
      "Custom_ Title (raw-name)",
    );
  });
});
