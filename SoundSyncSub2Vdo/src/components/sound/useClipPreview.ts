import { useEffect, useRef, useState } from "react";
import { getMedia } from "../../lib/player";
import { buildClipRanges, type ClipRange } from "../../lib/audio/clips";
import type { SubtitleBlock } from "../../lib/blocks/types";

interface UseClipPreviewOptions {
  blocks: SubtitleBlock[];
  selectedBlockIds: string[];
  activeBlock: SubtitleBlock | null;
  padStart: number;
  padEnd: number;
}

export function useClipPreview({
  blocks,
  selectedBlockIds,
  activeBlock,
  padStart,
  padEnd,
}: UseClipPreviewOptions) {
  const [previewing, setPreviewing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(-1);
  const previewRangesRef = useRef<ClipRange[]>([]);
  const previewStepRef = useRef(0);

  const stopPreview = () => {
    const media = getMedia();
    if (media && !media.paused) media.pause();
    setPreviewing(false);
    setPaused(false);
    setPreviewIdx(-1);
  };

  const playRanges = (ranges: ClipRange[]) => {
    const media = getMedia();
    if (!media || ranges.length === 0) return;
    previewRangesRef.current = ranges;
    previewStepRef.current = 0;
    setPreviewIdx(0);
    setPreviewing(true);
    setPaused(false);
    media.currentTime = ranges[0].startSec;
    void media.play().catch(() => {});
  };

  const startPreviewChecked = () => {
    const media = getMedia();
    if (!media || blocks.length === 0) return;
    const ranges = buildClipRanges(
      blocks,
      selectedBlockIds,
      padStart,
      padEnd,
      Number.isFinite(media.duration) ? media.duration : undefined,
    );
    playRanges(ranges);
  };

  const startPreviewSelectedRow = () => {
    const media = getMedia();
    if (!media || !activeBlock) return;
    const ranges = buildClipRanges(
      blocks,
      [activeBlock.id],
      padStart,
      padEnd,
      Number.isFinite(media.duration) ? media.duration : undefined,
    );
    playRanges(ranges);
  };

  const jumpPreviewStep = (delta: number) => {
    const media = getMedia();
    const ranges = previewRangesRef.current;
    if (!media || ranges.length === 0) return;
    const next = Math.max(
      0,
      Math.min(ranges.length - 1, previewStepRef.current + delta),
    );
    previewStepRef.current = next;
    setPreviewIdx(next);
    setPaused(false);
    media.currentTime = ranges[next].startSec;
    void media.play().catch(() => {});
  };

  const togglePauseResume = () => {
    const media = getMedia();
    if (!media || !previewing) return;
    if (media.paused) {
      setPaused(false);
      void media.play().catch(() => {});
    } else {
      media.pause();
      setPaused(true);
    }
  };

  useEffect(() => {
    if (!previewing || paused) return;
    const timer = window.setInterval(() => {
      const media = getMedia();
      const ranges = previewRangesRef.current;
      const step = previewStepRef.current;
      if (!media || step >= ranges.length) {
        stopPreview();
        return;
      }
      if (media.currentTime >= ranges[step].endSec) {
        const next = step + 1;
        if (next >= ranges.length) {
          stopPreview();
        } else {
          previewStepRef.current = next;
          setPreviewIdx(next);
          media.currentTime = ranges[next].startSec;
        }
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [previewing, paused]);

  return {
    previewing,
    paused,
    previewIdx,
    previewTotal: previewRangesRef.current.length,
    stopPreview,
    playRanges,
    startPreviewChecked,
    startPreviewSelectedRow,
    jumpPreviewStep,
    togglePauseResume,
  };
}
