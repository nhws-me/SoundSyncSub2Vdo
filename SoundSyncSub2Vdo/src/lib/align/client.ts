import { invoke } from "@tauri-apps/api/core";
import type {
  AlignmentSettings,
  WhisperCheckResult,
  WhisperOutput,
} from "./types";

export async function checkFasterWhisper(
  pythonPath: string,
): Promise<WhisperCheckResult> {
  return invoke<WhisperCheckResult>("check_faster_whisper", { pythonPath });
}

export async function cancelAlignment(): Promise<void> {
  await invoke("cancel_alignment");
}

export async function alignWhisperLocal(
  mediaPath: string,
  settings: AlignmentSettings,
  initialPrompt = "",
): Promise<WhisperOutput> {
  return invoke<WhisperOutput>("align_whisper_local", {
    mediaPath,
    pythonPath: settings.pythonPath,
    model: settings.model,
    device: settings.device,
    computeType: settings.computeType,
    batchSize: settings.batchSize ?? 8,
    language: settings.language,
    initialPrompt,
  });
}

export async function alignWhisperHttp(
  mediaPath: string,
  settings: AlignmentSettings,
): Promise<WhisperOutput> {
  return invoke<WhisperOutput>("align_whisper_http", {
    mediaPath,
    endpointUrl: settings.endpointUrl,
    model: settings.model,
    language: settings.language,
  });
}

export async function alignCtcLocal(
  mediaPath: string,
  transcriptLines: string[],
  settings: AlignmentSettings,
): Promise<WhisperOutput> {
  return invoke<WhisperOutput>("align_ctc_local", {
    mediaPath,
    pythonPath: settings.pythonPath,
    transcriptLines,
    device: settings.device,
    language: settings.language || "th",
  });
}

export interface CtcEnvStatus {
  pythonOk: boolean;
  pythonDetail: string;
  cuda: boolean;
  modelReady: boolean;
  modelPath: string;
  modelSizeMb: number;
}

export async function checkCtcEnv(pythonPath: string): Promise<CtcEnvStatus> {
  return invoke<CtcEnvStatus>("check_ctc_env", { pythonPath });
}

export async function downloadCtcModel(
  pythonPath: string,
): Promise<CtcEnvStatus> {
  return invoke<CtcEnvStatus>("download_ctc_model", { pythonPath });
}

export async function setupCtcAllInOne(
  pythonPath: string,
): Promise<CtcEnvStatus> {
  return invoke<CtcEnvStatus>("setup_ctc_all_in_one", { pythonPath });
}

export async function geminiTranscribe1(
  mediaPath: string,
  pythonPath: string,
  apiKey: string,
  vocabulary: string[],
  language = "th",
): Promise<WhisperOutput> {
  return invoke<WhisperOutput>("gemini_transcribe_1", {
    mediaPath,
    pythonPath,
    apiKey,
    vocabulary,
    language,
  });
}

export async function geminiTranscribeBatchRun(
  mediaPath: string,
  nextMediaPath: string | null,
  pythonPath: string,
  apiKey: string,
  vocabulary: string[],
  language = "th",
): Promise<WhisperOutput> {
  return invoke<WhisperOutput>("gemini_transcribe_batch_run", {
    mediaPath,
    nextMediaPath,
    pythonPath,
    apiKey,
    vocabulary,
    language,
  });
}

export async function geminiTranscribeBatchStop(): Promise<void> {
  await invoke("gemini_transcribe_batch_stop");
}
