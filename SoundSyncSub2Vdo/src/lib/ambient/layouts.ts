export type AspectRatioKey = "16:9" | "1:1" | "9:16";

export type MainLayoutCategory = "card" | "full-bg" | "blend";

export type CardLayoutId = "card-left" | "card-right" | "card-top" | "mini-top";

export type FullBgLayoutId = "full-bg" | "full-bg-blur";

export type AmbientLayoutId = CardLayoutId | FullBgLayoutId | "blend";

export const CARD_LAYOUTS_BY_ASPECT: Record<AspectRatioKey, readonly CardLayoutId[]> = {
  "16:9": ["card-left", "card-right", "card-top", "mini-top"],
  "1:1": ["card-top", "mini-top"],
  "9:16": ["card-top", "mini-top"],
};

export const FULL_BG_LAYOUTS: readonly FullBgLayoutId[] = [
  "full-bg",
  "full-bg-blur",
];

export const DEFAULT_LAYOUTS_BY_ASPECT: Record<AspectRatioKey, readonly AmbientLayoutId[]> = {
  "16:9": [
    "blend",
    "card-left",
    "card-right",
    "card-top",
    "mini-top",
    "full-bg",
    "full-bg-blur",
  ],
  "1:1": ["blend", "card-top", "mini-top", "full-bg", "full-bg-blur"],
  "9:16": ["blend", "card-top", "mini-top", "full-bg", "full-bg-blur"],
};

export function isCardLayout(id: string): id is CardLayoutId {
  return (
    id === "card-left" ||
    id === "card-right" ||
    id === "card-top" ||
    id === "mini-top"
  );
}

export function isFullBgLayout(id: string): id is FullBgLayoutId {
  return id === "full-bg" || id === "full-bg-blur";
}

function allowedSetForAspect(aspect: AspectRatioKey): Set<string> {
  return new Set<string>([
    "blend",
    ...CARD_LAYOUTS_BY_ASPECT[aspect],
    ...FULL_BG_LAYOUTS,
  ]);
}

/**
 * Canonicalize and migrate stored/legacy layout lists for a given aspect ratio.
 * Handles legacy aliases ("card", "cycle"), removes invalid or aspect-incompatible
 * IDs, deduplicates while preserving order, and falls back to the aspect default
 * when empty.
 */
export function normalizeLayoutsForAspect(
  raw: unknown,
  aspect: AspectRatioKey,
): AmbientLayoutId[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_LAYOUTS_BY_ASPECT[aspect]];
  }
  const allowed = allowedSetForAspect(aspect);
  const out: AmbientLayoutId[] = [];
  const push = (id: AmbientLayoutId) => {
    if (allowed.has(id) && !out.includes(id)) {
      out.push(id);
    }
  };

  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed === "card") {
      for (const c of CARD_LAYOUTS_BY_ASPECT[aspect]) push(c);
    } else if (trimmed === "cycle") {
      for (const d of DEFAULT_LAYOUTS_BY_ASPECT[aspect]) push(d);
    } else if (allowed.has(trimmed)) {
      push(trimmed as AmbientLayoutId);
    }
  }

  return out.length > 0 ? out : [...DEFAULT_LAYOUTS_BY_ASPECT[aspect]];
}

export interface LayoutSelectionInfo {
  hasCard: boolean;
  hasFullBg: boolean;
  hasBlend: boolean;
  cardSubtypes: CardLayoutId[];
  fullBgSubtypes: FullBgLayoutId[];
}

export function inspectLayoutSelection(
  layouts: readonly string[],
  aspect: AspectRatioKey,
): LayoutSelectionInfo {
  const validCards = new Set<string>(CARD_LAYOUTS_BY_ASPECT[aspect]);
  const cardSubtypes: CardLayoutId[] = [];
  const fullBgSubtypes: FullBgLayoutId[] = [];
  let hasBlend = false;

  for (const id of layouts) {
    if (id === "blend") {
      hasBlend = true;
    } else if (validCards.has(id) && !cardSubtypes.includes(id as CardLayoutId)) {
      cardSubtypes.push(id as CardLayoutId);
    } else if (isFullBgLayout(id) && !fullBgSubtypes.includes(id)) {
      fullBgSubtypes.push(id);
    }
  }

  return {
    hasCard: cardSubtypes.length > 0,
    hasFullBg: fullBgSubtypes.length > 0,
    hasBlend,
    cardSubtypes,
    fullBgSubtypes,
  };
}

export interface RememberedSubtypes {
  cardSubtypes?: readonly CardLayoutId[];
  fullBgSubtypes?: readonly FullBgLayoutId[];
}

/**
 * Toggle one of the 3 main layout categories ("card" | "full-bg" | "blend").
 * Guarantees at least one layout remains selected.
 */
export function toggleMainCategory(
  layouts: readonly string[],
  category: MainLayoutCategory,
  aspect: AspectRatioKey,
  remembered?: RememberedSubtypes,
): AmbientLayoutId[] {
  const current = normalizeLayoutsForAspect(layouts, aspect);
  const info = inspectLayoutSelection(current, aspect);

  if (category === "card") {
    if (info.hasCard) {
      const next = current.filter((id) => !isCardLayout(id));
      return next.length > 0 ? next : current;
    }
    const validCards = new Set<string>(CARD_LAYOUTS_BY_ASPECT[aspect]);
    const restore = (remembered?.cardSubtypes ?? []).filter((id) =>
      validCards.has(id),
    );
    const toAdd =
      restore.length > 0 ? restore : [...CARD_LAYOUTS_BY_ASPECT[aspect]];
    return normalizeLayoutsForAspect([...current, ...toAdd], aspect);
  }

  if (category === "full-bg") {
    if (info.hasFullBg) {
      const next = current.filter((id) => !isFullBgLayout(id));
      return next.length > 0 ? next : current;
    }
    const restore = (remembered?.fullBgSubtypes ?? []).filter(isFullBgLayout);
    const toAdd: FullBgLayoutId[] =
      restore.length > 0 ? restore : [...FULL_BG_LAYOUTS];
    return normalizeLayoutsForAspect([...current, ...toAdd], aspect);
  }

  // category === "blend"
  if (info.hasBlend) {
    const next = current.filter((id) => id !== "blend");
    return next.length > 0 ? next : current;
  }
  return normalizeLayoutsForAspect([...current, "blend"], aspect);
}

/**
 * Toggle a card subtype (e.g. "card-left"). If unchecking the last card subtype:
 * - When another main category is active, turns off the Card category.
 * - When Card is the only active category, keeps it checked.
 */
export function toggleCardSubtype(
  layouts: readonly string[],
  subtype: CardLayoutId,
  aspect: AspectRatioKey,
): AmbientLayoutId[] {
  if (!CARD_LAYOUTS_BY_ASPECT[aspect].includes(subtype)) {
    return normalizeLayoutsForAspect(layouts, aspect);
  }
  const current = normalizeLayoutsForAspect(layouts, aspect);
  if (current.includes(subtype)) {
    const next = current.filter((id) => id !== subtype);
    return next.length > 0 ? next : current;
  }
  return normalizeLayoutsForAspect([...current, subtype], aspect);
}

/**
 * Toggle a full-screen background subtype ("full-bg" or "full-bg-blur").
 * Same non-empty guarantee as toggleCardSubtype.
 */
export function toggleFullBgSubtype(
  layouts: readonly string[],
  subtype: FullBgLayoutId,
  aspect: AspectRatioKey,
): AmbientLayoutId[] {
  const current = normalizeLayoutsForAspect(layouts, aspect);
  if (current.includes(subtype)) {
    const next = current.filter((id) => id !== subtype);
    return next.length > 0 ? next : current;
  }
  return normalizeLayoutsForAspect([...current, subtype], aspect);
}

export function selectAllCardSubtypes(
  layouts: readonly string[],
  aspect: AspectRatioKey,
): AmbientLayoutId[] {
  const current = normalizeLayoutsForAspect(layouts, aspect);
  return normalizeLayoutsForAspect(
    [...current, ...CARD_LAYOUTS_BY_ASPECT[aspect]],
    aspect,
  );
}

export function selectAllLayoutsForAspect(
  aspect: AspectRatioKey,
): AmbientLayoutId[] {
  return [
    "blend",
    ...CARD_LAYOUTS_BY_ASPECT[aspect],
    ...FULL_BG_LAYOUTS,
  ];
}
