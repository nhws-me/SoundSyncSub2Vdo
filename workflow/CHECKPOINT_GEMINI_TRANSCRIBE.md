# Checkpoint: `gemini_transcribe_1` (Working Baseline)

Saved before experimenting with audio breath-pause / silence-based line splitting.
User confirmed this baseline produces accurate Thai word transcription and reasonable timing.

## Current Grouping & Gap Parameters

1. **`SoundSyncSub2Vdo/src-tauri/src/align.rs` (`gemini_transcribe_1`)**:
   - `max_chars = 48`
   - `max_gap = 0.35`
   - Split condition:
     ```python
     gap > max_gap
     or (cur_len >= 22 and gap >= 0.12)
     or (cur_len + len(w["word"])) > max_chars
     ```
2. **Block Gap Post-Processing**:
   - `setBlockGapBeforeNext(blocks, 0.4)` in:
     - `SoundSyncSub2Vdo/src/components/AlignPanel.tsx`
     - `SoundSyncSub2Vdo/src/lib/pipeline/generate.ts`
     - `SoundSyncSub2Vdo/src/lib/pipeline/align.ts`
