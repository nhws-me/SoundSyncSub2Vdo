import { STORAGE_KEYS } from "../storage/migrate";

export interface YouTubeUploadHistoryEntry {
  filePath: string;
  fileName: string;
  title: string;
  videoId: string;
  url: string;
  uploadedAt: string;
}

const HISTORY_KEY = STORAGE_KEYS.YOUTUBE_UPLOAD_HISTORY;
const MAX_HISTORY = 300;

function normalizePath(p: string): string {
  return p.trim().replace(/\\/g, "/").toLowerCase();
}

export function extractFileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

export function loadUploadHistory(): YouTubeUploadHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUploadHistory(entries: YouTubeUploadHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_HISTORY)));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertUploadHistory(
  history: YouTubeUploadHistoryEntry[],
  entry: YouTubeUploadHistoryEntry,
): YouTubeUploadHistoryEntry[] {
  const norm = normalizePath(entry.filePath);
  const filtered = history.filter((h) => normalizePath(h.filePath) !== norm);
  return [entry, ...filtered].slice(0, MAX_HISTORY);
}

export function findUploadedEntry(
  history: YouTubeUploadHistoryEntry[],
  filePath: string,
): YouTubeUploadHistoryEntry | undefined {
  const norm = normalizePath(filePath);
  const byPath = history.find((h) => normalizePath(h.filePath) === norm);
  if (byPath) return byPath;
  const name = extractFileName(filePath).toLowerCase();
  return history.find((h) => h.fileName.toLowerCase() === name);
}
