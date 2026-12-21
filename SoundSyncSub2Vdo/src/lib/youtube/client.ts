import { invoke } from "@tauri-apps/api/core";

export interface YouTubeAuthStatus {
  connected: boolean;
  channelTitle: string;
  channelId: string;
}

export interface YouTubeUploadResult {
  videoId: string;
  url: string;
  thumbnailApplied?: boolean;
  thumbnailWarning?: string | null;
  playlistAdded?: boolean;
  playlistWarning?: string | null;
}

export interface YouTubePlaylist {
  id: string;
  title: string;
}

export interface YouTubeUploadProgress {
  pct: number;
  label: string;
}

export async function youtubeAuthStatus(): Promise<YouTubeAuthStatus> {
  return invoke<YouTubeAuthStatus>("youtube_auth_status");
}

export async function youtubeAuthStart(
  pythonPath: string,
  clientId: string,
  clientSecret: string,
): Promise<YouTubeAuthStatus> {
  return invoke<YouTubeAuthStatus>("youtube_auth_start", {
    pythonPath,
    clientId,
    clientSecret,
  });
}

export async function youtubeAuthLogout(): Promise<void> {
  await invoke("youtube_auth_logout");
}

export async function youtubeListPlaylists(
  pythonPath: string,
): Promise<YouTubePlaylist[]> {
  return invoke<YouTubePlaylist[]>("youtube_list_playlists", { pythonPath });
}

export interface YouTubeUploadOptions {
  categoryId?: string;
  defaultLanguage?: string;
  madeForKids?: boolean;
  autoThumbnail?: boolean;
  playlistId?: string;
  publishAt?: string;
}

export async function youtubeCancelUpload(): Promise<void> {
  await invoke("youtube_cancel_upload");
}

export async function youtubeUploadVideo(
  pythonPath: string,
  videoPath: string,
  title: string,
  description: string,
  tags: string[],
  privacyStatus: "private" | "unlisted" | "public",
  options?: YouTubeUploadOptions,
): Promise<YouTubeUploadResult> {
  return invoke<YouTubeUploadResult>("youtube_upload_video", {
    pythonPath,
    videoPath,
    title,
    description,
    tags,
    privacyStatus,
    categoryId: options?.categoryId ?? "22",
    defaultLanguage: options?.defaultLanguage ?? "th",
    madeForKids: options?.madeForKids ?? false,
    autoThumbnail: options?.autoThumbnail ?? true,
    playlistId: options?.playlistId || undefined,
    publishAt: options?.publishAt || undefined,
  });
}
