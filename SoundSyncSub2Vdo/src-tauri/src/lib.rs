pub mod acp;
pub mod align;
pub mod ambient;
pub mod audio;
pub mod batch;
pub mod clips;
mod db;
pub mod export;
mod files;
pub mod gemini;
mod info;
pub mod translate;
pub mod youtube;

use tauri::Manager;

/// Prevent a spawned child process from opening a visible console window on Windows.
pub(crate) fn no_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            audio::init_ffmpeg_dir(&handle);
            align::init_env_dir(&handle);
            app.manage(db::init(&handle)?);
            audio::purge_old_temp_chunks();
            ambient::purge_old_ambient_temp_dirs();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio::check_ffmpeg,
            audio::check_ffmpeg_status,
            audio::download_ffmpeg_sidecar,
            audio::extract_audio_chunks,
            audio::cleanup_chunk_dir,
            audio::waveform_peaks,
            batch::scan_media_folder,
            batch::scan_align_folder,
            batch::scan_video_folder,
            batch::list_photos_in_folder,
            batch::onedrive_free_space,
            batch::is_cloud_only,
            clips::export_audio_clips,
            export::export_captioned_video,
            export::font_metric_ratios,
            gemini::transcribe_chunk,
            gemini::transcribe_chunk_with_usage,
            acp::acp_detect_agents,
            acp::acp_ping_agent,
            acp::acp_transcribe_chunk,
            acp::acp_cancel,
            align::check_faster_whisper,
            align::check_ctc_env,
            align::download_ctc_model,
            align::setup_ctc_all_in_one,
            align::align_whisper_local,
            align::align_ctc_local,
            align::gemini_transcribe_1,
            align::gemini_transcribe_batch_run,
            align::gemini_transcribe_batch_stop,
            align::align_whisper_http,
            align::cancel_alignment,
            ambient::check_ambient_python,
            ambient::render_ambient_video,
            ambient::preview_ambient_frame,
            ambient::export_ambient_cover,
            ambient::cancel_ambient_video,
            ambient::cleanup_temp_files,
            translate::translate_chat,
            translate::list_models,
            files::save_text_file,
            files::read_text_file,
            files::path_exists,
            files::delete_file_if_exists,
            info::app_info,
            db::db_version,
            db::project_save,
            db::project_list,
            db::project_load,
            db::project_delete,
            db::settings_get,
            db::settings_set,
            db::usage_get_month,
            db::usage_add,
            db::usage_reset_month,
            youtube::youtube_auth_status,
            youtube::youtube_auth_start,
            youtube::youtube_auth_logout,
            youtube::youtube_list_playlists,
            youtube::youtube_upload_video,
            youtube::youtube_cancel_upload
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
