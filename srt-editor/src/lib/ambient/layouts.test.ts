import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYOUTS_BY_ASPECT,
  inspectLayoutSelection,
  normalizeLayoutsForAspect,
  selectAllCardSubtypes,
  selectAllLayoutsForAspect,
  toggleCardSubtype,
  toggleFullBgSubtype,
  toggleMainCategory,
} from "./layouts";

describe("DEFAULT_LAYOUTS_BY_ASPECT", () => {
  it("includes both full-bg and full-bg-blur by default for all aspect ratios", () => {
    for (const aspect of ["16:9", "1:1", "9:16"] as const) {
      expect(DEFAULT_LAYOUTS_BY_ASPECT[aspect]).toContain("full-bg");
      expect(DEFAULT_LAYOUTS_BY_ASPECT[aspect]).toContain("full-bg-blur");
    }
  });
});

describe("normalizeLayoutsForAspect", () => {
  it("preserves valid layouts including full-bg and full-bg-blur", () => {
    expect(
      normalizeLayoutsForAspect(["full-bg", "full-bg-blur", "blend"], "16:9"),
    ).toEqual(["full-bg", "full-bg-blur", "blend"]);
  });

  it("migrates legacy 'card' alias to aspect-specific card subtypes", () => {
    expect(normalizeLayoutsForAspect(["card"], "16:9")).toEqual([
      "card-left",
      "card-right",
      "card-top",
      "mini-top",
    ]);
    expect(normalizeLayoutsForAspect(["card"], "1:1")).toEqual([
      "card-top",
      "mini-top",
    ]);
  });

  it("migrates legacy 'cycle' alias to aspect defaults", () => {
    expect(normalizeLayoutsForAspect(["cycle"], "9:16")).toEqual([
      ...DEFAULT_LAYOUTS_BY_ASPECT["9:16"],
    ]);
  });

  it("drops aspect-incompatible and unknown IDs, deduplicates, and falls back when empty", () => {
    expect(
      normalizeLayoutsForAspect(
        ["card-left", "card-top", "card-top", "unknown-id"],
        "1:1",
      ),
    ).toEqual(["card-top"]);

    expect(normalizeLayoutsForAspect([], "16:9")).toEqual([
      ...DEFAULT_LAYOUTS_BY_ASPECT["16:9"],
    ]);
    expect(normalizeLayoutsForAspect(["card-left"], "9:16")).toEqual([
      ...DEFAULT_LAYOUTS_BY_ASPECT["9:16"],
    ]);
    expect(normalizeLayoutsForAspect(null, "1:1")).toEqual([
      ...DEFAULT_LAYOUTS_BY_ASPECT["1:1"],
    ]);
  });
});

describe("inspectLayoutSelection", () => {
  it("groups active layouts into the 3 main categories", () => {
    const info = inspectLayoutSelection(
      ["blend", "card-left", "mini-top", "full-bg-blur"],
      "16:9",
    );
    expect(info).toEqual({
      hasCard: true,
      hasFullBg: true,
      hasBlend: true,
      cardSubtypes: ["card-left", "mini-top"],
      fullBgSubtypes: ["full-bg-blur"],
    });
  });
});

describe("toggleMainCategory", () => {
  it("turns off a category when another category remains", () => {
    expect(
      toggleMainCategory(["blend", "card-left", "card-right"], "card", "16:9"),
    ).toEqual(["blend"]);
  });

  it("refuses to turn off the last remaining category", () => {
    expect(toggleMainCategory(["blend"], "blend", "16:9")).toEqual(["blend"]);
    expect(toggleMainCategory(["full-bg-blur"], "full-bg", "1:1")).toEqual([
      "full-bg-blur",
    ]);
  });

  it("restores remembered subtypes when re-enabling card or full-bg", () => {
    expect(
      toggleMainCategory(["blend"], "card", "16:9", {
        cardSubtypes: ["card-right"],
      }),
    ).toEqual(["blend", "card-right"]);

    expect(
      toggleMainCategory(["blend"], "full-bg", "9:16", {
        fullBgSubtypes: ["full-bg-blur"],
      }),
    ).toEqual(["blend", "full-bg-blur"]);
  });

  it("falls back to default subtypes when no remembered subtypes are given", () => {
    expect(toggleMainCategory(["blend"], "card", "1:1")).toEqual([
      "blend",
      "card-top",
      "mini-top",
    ]);
    expect(toggleMainCategory(["blend"], "full-bg", "1:1")).toEqual([
      "blend",
      "full-bg",
      "full-bg-blur",
    ]);
  });
});

describe("toggleCardSubtype & toggleFullBgSubtype", () => {
  it("adds and removes card subtypes without ever emptying the list", () => {
    expect(toggleCardSubtype(["card-left"], "card-left", "16:9")).toEqual([
      "card-left",
    ]);
    expect(
      toggleCardSubtype(["blend", "card-left"], "card-left", "16:9"),
    ).toEqual(["blend"]);
    expect(toggleCardSubtype(["blend"], "card-top", "1:1")).toEqual([
      "blend",
      "card-top",
    ]);
  });

  it("supports selecting clear, blurred, or both full-bg subtypes", () => {
    expect(
      toggleFullBgSubtype(["full-bg"], "full-bg-blur", "16:9"),
    ).toEqual(["full-bg", "full-bg-blur"]);
    expect(
      toggleFullBgSubtype(["full-bg", "full-bg-blur"], "full-bg", "16:9"),
    ).toEqual(["full-bg-blur"]);
    expect(
      toggleFullBgSubtype(["full-bg-blur"], "full-bg-blur", "16:9"),
    ).toEqual(["full-bg-blur"]);
  });

  it("selects all card subtypes or all layouts for an aspect", () => {
    expect(selectAllCardSubtypes(["blend"], "1:1")).toEqual([
      "blend",
      "card-top",
      "mini-top",
    ]);
    expect(selectAllLayoutsForAspect("9:16")).toEqual([
      "blend",
      "card-top",
      "mini-top",
      "full-bg",
      "full-bg-blur",
    ]);
  });
});
