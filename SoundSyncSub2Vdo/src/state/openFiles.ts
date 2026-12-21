import { convertFileSrc } from "@tauri-apps/api/core";
import { classifyPath } from "../lib/media/kind";
import { parseSrt } from "../lib/srt/parse";
import { parseVtt } from "../lib/vtt/parse";
import { pathExists, readTextFile } from "../lib/audio/tauri";
import { translate } from "../lib/i18n";
import { toast } from "./toasts";
import { useAppStore } from "./store";

/**
 * Open one path by what it is. Shared by the toolbar's file dialogs and the
 * window's drag-and-drop, so both behave identically.
 */
export async function openPath(path: string): Promise<void> {
  const store = useAppStore.getState();
  const lang = store.settings.uiLanguage;
  const kind = classifyPath(path);

  if (kind === "srt" || kind === "vtt") {
    const label = kind.toUpperCase();
    try {
      const text = await readTextFile(path);
      const blocks = kind === "vtt" ? parseVtt(text) : parseSrt(text);
      store.setBlocks(blocks);
      store.setSubtitlePath(path);
      store.appendLog(`Loaded ${blocks.length} block(s) from ${path}`, "ok");
    } catch (e) {
      store.appendLog(
        `Could not read ${label}: ${e instanceof Error ? e.message : e}`,
        "err",
      );
    }
    return;
  }

  if (kind === "video" || kind === "audio") {
    store.setMedia(path, convertFileSrc(path), kind);
    store.appendLog(translate(lang, "log.opened", { kind, path }), "ok");

    // Auto-load matching .srt and .txt files with the same stem in the same folder.
    const stemPath = path.replace(/\.[^.\\/]+$/, "");
    if (stemPath && stemPath !== path) {
      const autoLoaded: string[] = [];
      const srtCandidate = `${stemPath}.srt`;
      try {
        if (await pathExists(srtCandidate)) {
          const text = await readTextFile(srtCandidate);
          const blocks = parseSrt(text);
          const latest = useAppStore.getState();
          latest.setBlocks(blocks);
          latest.setSubtitlePath(srtCandidate);
          latest.appendLog(`Auto-loaded ${blocks.length} block(s) from ${srtCandidate}`, "ok");
          autoLoaded.push(".srt");
        }
      } catch {
        // Ignore auto-load failures so opening media never breaks
      }

      const txtCandidate = `${stemPath}.txt`;
      try {
        if (await pathExists(txtCandidate)) {
          const content = await readTextFile(txtCandidate);
          const latest = useAppStore.getState();
          latest.setAlignTranscript(content);
          latest.setAlignTxtPath(txtCandidate);
          latest.appendLog(`Auto-loaded transcript from ${txtCandidate}`, "ok");
          autoLoaded.push(".txt");
        }
      } catch {
        // Ignore auto-load failures so opening media never breaks
      }

      if (autoLoaded.length > 0) {
        const lang = useAppStore.getState().settings.uiLanguage;
        toast.ok(translate(lang, "app.autoLoadedMatch", { items: autoLoaded.join(lang === "th" ? " และ " : " & ") }));
      }
    }
    return;
  }

  store.appendLog(`Unsupported file: ${path}`, "err");
}
