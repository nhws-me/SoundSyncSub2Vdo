import { describe, expect, it } from "vitest";
import {
  buildVideoOutputName,
  flattenSingleLineTitle,
  formatEpisodeTitle,
  resolveAspectEpisodeTitle,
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

  it("flattens newlines in output filenames while preserving them in formatted titles", () => {
    const raw = "EP.01 - บรรทัดที่หนึ่ง\nบรรทัดที่สอง\r\nบรรทัดที่สาม";
    const formatted = formatEpisodeTitle(raw, "strip-prefix");
    expect(formatted).toBe("บรรทัดที่หนึ่ง\nบรรทัดที่สอง\nบรรทัดที่สาม");
    expect(flattenSingleLineTitle(formatted)).toBe(
      "บรรทัดที่หนึ่ง บรรทัดที่สอง บรรทัดที่สาม",
    );
    expect(sanitizeOutputBaseName(formatted)).toBe(
      "บรรทัดที่หนึ่ง บรรทัดที่สอง บรรทัดที่สาม",
    );
    expect(buildVideoOutputName("ep01", formatted, raw)).toBe(
      "บรรทัดที่หนึ่ง บรรทัดที่สอง บรรทัดที่สาม (ep01)",
    );
  });

  it("preserves newlines in strip-parentheses and after-delimiter modes", () => {
    expect(
      formatEpisodeTitle("EP.01 (part 1) บรรทัดหนึ่ง\nบรรทัดสอง", "strip-parentheses"),
    ).toBe("บรรทัดหนึ่ง\nบรรทัดสอง");
    expect(
      formatEpisodeTitle("prefix :: บรรทัดหนึ่ง\nบรรทัดสอง", "after-delimiter", "::"),
    ).toBe("บรรทัดหนึ่ง\nบรรทัดสอง");
  });

  it("resolves per-aspect title override or falls back to main formatted title", () => {
    expect(resolveAspectEpisodeTitle("หลัก 1\nหลัก 2", "")).toBe("หลัก 1\nหลัก 2");
    expect(resolveAspectEpisodeTitle("หลัก 1\nหลัก 2", "  ")).toBe("หลัก 1\nหลัก 2");
    expect(resolveAspectEpisodeTitle("หลัก 1\nหลัก 2", "เฉพาะ 9:16\nบรรทัด 2\nบรรทัด 3")).toBe(
      "เฉพาะ 9:16\nบรรทัด 2\nบรรทัด 3",
    );
  });
});
