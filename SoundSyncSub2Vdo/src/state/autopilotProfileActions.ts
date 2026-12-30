import { saveBatchSaveCoversPref } from "../lib/ambient/batch";
import {
  captureVideoSnapshot,
  createAutopilotProfile,
  deleteAutopilotProfile,
  findAutopilotProfile,
  renameAutopilotProfile,
  saveActiveAutopilotProfileId,
  saveAutopilotProfiles,
  snapshotToVideoPatch,
  suggestProfileName,
  updateAutopilotProfile,
  upsertAutopilotProfile,
  type AutopilotJobProfile,
} from "../lib/autopilot/profiles";
import {
  saveAutopilotOutputDir,
  saveAutopilotState,
  saveLastAutopilotFolder,
} from "../lib/autopilot/storage";
import type { AutopilotState } from "../lib/autopilot/types";
import { translate, type TKey } from "../lib/i18n";
import { useAppStore } from "./store";
import { toast } from "./toasts";
import type { AutopilotStoreGet, AutopilotStoreSet } from "./autopilotStore";

function tr(key: TKey, vars?: Record<string, string | number>): string {
  return translate(useAppStore.getState().settings.uiLanguage, key, vars);
}

export function applyProfileVideoToAppStore(profile: AutopilotJobProfile): void {
  const patch = snapshotToVideoPatch(profile.video);
  useAppStore.getState().setVideoField(patch);
  saveBatchSaveCoversPref(patch.videoBatchSaveCovers);
}

export function createAutopilotProfileActions(
  set: AutopilotStoreSet,
  get: AutopilotStoreGet,
  makeInitialAutopilotState: () => AutopilotState,
) {
  return {
    syncActiveProfileSnapshot: () => {
      const { initialized, activeProfileId, profiles, folder, outputDir } = get();
      if (!initialized || !activeProfileId) return;
      if (!findAutopilotProfile(profiles, activeProfileId)) return;
      const video = captureVideoSnapshot(useAppStore.getState());
      const nextProfiles = updateAutopilotProfile(profiles, activeProfileId, {
        folderPath: folder,
        outputDir,
        video,
      });
      saveAutopilotProfiles(nextProfiles);
      set({ profiles: nextProfiles });
    },

    createProfile: (name: string) => {
      const { running, profiles, folder, outputDir } = get();
      if (running) return;
      get().syncActiveProfileSnapshot();
      const latestProfiles = get().profiles;
      const cleanName =
        name.trim() ||
        suggestProfileName(
          folder,
          latestProfiles.map((p) => p.name),
        );
      const created = createAutopilotProfile({
        name: cleanName,
        folderPath: folder,
        outputDir,
        video: captureVideoSnapshot(useAppStore.getState()),
      });
      const nextProfiles = upsertAutopilotProfile(
        profiles.length ? latestProfiles : [],
        created,
      );
      saveAutopilotProfiles(nextProfiles);
      saveActiveAutopilotProfileId(created.id);
      set({
        profiles: nextProfiles,
        activeProfileId: created.id,
        initialized: true,
      });
      toast.ok(tr("autopilot.profileCreatedToast", { name: created.name }));
    },

    switchProfile: async (profileId: string) => {
      const {
        running,
        scanning,
        activeProfileId,
        profiles,
        folder,
        state,
        hasSavedFile,
      } = get();
      if (running || scanning || profileId === activeProfileId) return;
      const target = findAutopilotProfile(profiles, profileId);
      if (!target) return;

      // Auto-save current active profile snapshot + current folder state before switching
      get().syncActiveProfileSnapshot();
      if (folder && (hasSavedFile || state.items.length > 0)) {
        await saveAutopilotState(folder, state).catch(() => {});
      }

      // Apply target profile's VideoTab visual snapshot & local output folder
      applyProfileVideoToAppStore(target);
      saveAutopilotOutputDir(target.outputDir);
      saveActiveAutopilotProfileId(target.id);
      set({
        activeProfileId: target.id,
        outputDir: target.outputDir,
      });

      if (target.folderPath) {
        await get().scanFolderAndMerge(target.folderPath, true, {
          loadExisting: true,
        });
      } else {
        saveLastAutopilotFolder("");
        set({
          folder: "",
          state: makeInitialAutopilotState(),
          hasSavedFile: false,
          initialized: true,
        });
      }

      toast.ok(tr("autopilot.profileSwitchedToast", { name: target.name }));
    },

    renameProfile: (profileId: string, newName: string) => {
      const { running, profiles } = get();
      const clean = newName.trim();
      if (running || !clean) return;
      const nextProfiles = renameAutopilotProfile(profiles, profileId, clean);
      saveAutopilotProfiles(nextProfiles);
      set({ profiles: nextProfiles });
      toast.ok(tr("autopilot.profileRenamedToast", { name: clean }));
    },

    deleteProfile: (profileId: string) => {
      const { running, profiles, activeProfileId } = get();
      if (running) return;
      const target = findAutopilotProfile(profiles, profileId);
      if (!target) return;
      const nextProfiles = deleteAutopilotProfile(profiles, profileId);
      const nextActiveId = activeProfileId === profileId ? null : activeProfileId;
      saveAutopilotProfiles(nextProfiles);
      saveActiveAutopilotProfileId(nextActiveId);
      set({
        profiles: nextProfiles,
        activeProfileId: nextActiveId,
      });
      toast.info(tr("autopilot.profileDeletedToast", { name: target.name }));
    },
  };
}
