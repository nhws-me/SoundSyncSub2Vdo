import type { SubtitleBlock } from "../lib/blocks/types";
import {
  mergeWithPrevious,
  mergeWithNext,
  splitBlock,
  cutBlockAtCaret,
  setBlockTimes,
  updateBlockText,
  updateBlockTranslation,
  removeBlock,
  sameBlockList,
} from "../lib/blocks/ops";
import {
  emptyHistory,
  record,
  redo as redoStep,
  undo as undoStep,
  type History,
} from "../lib/history/stack";
import { applyTranslations, stripLanguage } from "../lib/translate/batch";
import type { TKey } from "../lib/i18n";

/**
 * Undo history over the block list. Labels are dictionary keys so the buttons
 * can name what they are about to undo in the interface's own language.
 */
export type BlockHistory = History<SubtitleBlock[], TKey>;

export interface BlockSliceState {
  blocks: SubtitleBlock[];
  selectedBlockIds: string[];
  history: BlockHistory;
}

export interface BlockSliceActions {
  setBlocks: (blocks: SubtitleBlock[]) => void;
  toggleBlockSelected: (id: string) => void;
  selectAllBlocks: () => void;
  clearBlockSelection: () => void;
  invertBlockSelection: () => void;
  editText: (id: string, text: string) => void;
  editTranslation: (id: string, lang: string, text: string) => void;
  applyTranslationBatch: (
    lang: string,
    indices: number[],
    results: Map<number, string>,
  ) => void;
  dropLanguage: (lang: string) => void;
  mergePrev: (id: string) => void;
  mergeNext: (id: string) => void;
  split: (id: string, wordIndex?: number) => void;
  cutAtCaret: (id: string, caret: number | null) => void;
  setTimes: (id: string, start: number, end: number) => void;
  remove: (id: string) => void;
  /** Replace the whole list in one undoable step (replace-all, batch retiming). */
  applyBulkEdit: (blocks: SubtitleBlock[], label?: TKey) => void;
  undo: () => void;
  redo: () => void;
}

/**
 * One undoable edit: record the list as it was, then swap in the new one.
 * A change that leaves every value where it was records nothing, so undo never
 * has a step that does nothing visible. `coalesce` groups a run of changes —
 * keystrokes in one block, a burst of arrow-key nudges — into a single step.
 */
export function edit(
  state: Pick<BlockSliceState, "blocks" | "history">,
  next: SubtitleBlock[],
  label: TKey,
  coalesce: string | null = null,
): Partial<BlockSliceState> {
  if (sameBlockList(state.blocks, next)) return {};
  return {
    blocks: next,
    history: record(state.history, state.blocks, label, { coalesce }),
  };
}

type BlockSetState<T extends BlockSliceState> = (
  partial: Partial<BlockSliceState> | ((state: T) => Partial<BlockSliceState>),
) => void;

export function createBlockActions<T extends BlockSliceState>(
  set: BlockSetState<T>,
): BlockSliceActions {
  return {
    // A fresh list (open, generate) belongs to another document: nothing before
    // it is worth stepping back into.
    setBlocks: (blocks) =>
      set({
        blocks,
        selectedBlockIds: [],
        history: emptyHistory<SubtitleBlock[], TKey>(),
      }),
    toggleBlockSelected: (id) =>
      set((s) => ({
        selectedBlockIds: s.selectedBlockIds.includes(id)
          ? s.selectedBlockIds.filter((x) => x !== id)
          : [...s.selectedBlockIds, id],
      })),
    selectAllBlocks: () =>
      set((s) => ({ selectedBlockIds: s.blocks.map((b) => b.id) })),
    clearBlockSelection: () => set({ selectedBlockIds: [] }),
    invertBlockSelection: () =>
      set((s) => {
        const sel = new Set(s.selectedBlockIds);
        return {
          selectedBlockIds: s.blocks.filter((b) => !sel.has(b.id)).map((b) => b.id),
        };
      }),
    applyBulkEdit: (blocks, label = "history.bulk") =>
      set((s) => edit(s, blocks, label)),
    undo: () =>
      set((s) => {
        const step = undoStep(s.history, s.blocks);
        return step ? { blocks: step.state, history: step.history } : {};
      }),
    redo: () =>
      set((s) => {
        const step = redoStep(s.history, s.blocks);
        return step ? { blocks: step.state, history: step.history } : {};
      }),
    editText: (id, text) =>
      set((s) =>
        edit(s, updateBlockText(s.blocks, id, text), "history.text", `text:${id}`),
      ),
    editTranslation: (id, lang, text) =>
      set((s) =>
        edit(
          s,
          updateBlockTranslation(s.blocks, id, lang, text),
          "history.translationText",
          `translation:${id}:${lang}`,
        ),
      ),
    applyTranslationBatch: (lang, indices, results) =>
      set((s) =>
        edit(
          s,
          applyTranslations(s.blocks, lang, indices, results),
          "history.translate",
        ),
      ),
    dropLanguage: (lang) =>
      set((s) => edit(s, stripLanguage(s.blocks, lang), "history.dropLanguage")),
    mergePrev: (id) =>
      set((s) => edit(s, mergeWithPrevious(s.blocks, id), "history.merge")),
    mergeNext: (id) =>
      set((s) => edit(s, mergeWithNext(s.blocks, id), "history.merge")),
    split: (id, wordIndex) =>
      set((s) => edit(s, splitBlock(s.blocks, id, wordIndex), "history.cut")),
    cutAtCaret: (id, caret) =>
      set((s) => edit(s, cutBlockAtCaret(s.blocks, id, caret), "history.cut")),
    setTimes: (id, start, end) =>
      set((s) =>
        edit(
          s,
          setBlockTimes(s.blocks, id, start, end),
          "history.times",
          `times:${id}`,
        ),
      ),
    remove: (id) =>
      set((s) => edit(s, removeBlock(s.blocks, id), "history.delete")),
  };
}
