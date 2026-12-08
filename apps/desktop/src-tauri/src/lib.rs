//! Native core of the Worship Q desktop app, and of its phone and tablet builds.
//!
//! Kept deliberately small (decision D12): windows, files, fonts, the database, file
//! transfers, the localhost overlay page, venue-network connections and the OBS link. All presentation, planning and
//! synchronization logic lives in the shared TypeScript packages.
//!
//! The phone and tablet builds (native apps plan) leave out what only a computer has: the
//! slideshow window, the overlay page, OBS, remembered window places and the updater.

#[cfg(desktop)]
mod audio_output;
// iOS's mDNS; also compiled for tests on macOS, which has the same calls.
#[cfg(any(target_os = "ios", all(test, target_os = "macos")))]
mod bonjour;
mod cloud;
mod db;
mod dev_restart;
// Its one-read limit runs on Windows only; it is tested everywhere.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
mod clipboard;
mod device_name;
mod files;
mod pasted_files;
mod pasted_image;
// Its decision runs on Windows only; it is tested everywhere.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
mod firewall;
mod fonts;
mod instances;
// Its decision runs on Windows only; it is tested everywhere.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
mod keyboard;
mod keychain;
mod lan;
mod launch_link;
mod media;
#[cfg(desktop)]
mod obs;
#[cfg(desktop)]
mod output;
#[cfg(desktop)]
mod overlay;
mod power;
mod remote_list;
mod web;
mod workspaces;

use std::fs;
use tauri::webview::PageLoadEvent;
#[cfg(desktop)]
use tauri::{Emitter, LogicalSize};
use tauri::{Manager, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_window_state::{StateFlags, WindowExt};

/// Names the app on its own requests to a server (uploads, downloads, backups). Firewalls in
/// front of a server, such as AWS WAF's managed rules, block requests without a user agent.
pub(crate) const USER_AGENT: &str = concat!("WorshipQ/", env!("CARGO_PKG_VERSION"));

#[cfg(desktop)]
const WINDOW_STATE_FLAGS: StateFlags = StateFlags::SIZE
    .union(StateFlags::POSITION)
    .union(StateFlags::MAXIMIZED)
    .union(StateFlags::FULLSCREEN);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Keeps `tauri dev` and its dev server running when the app reopens in a workspace.
    #[cfg(all(desktop, debug_assertions, windows))]
    dev_restart::supervise_unless_supervised();
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init());
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        // The operator window opens where it was left. The output is placed on a chosen
        // monitor each time, so it is left out. The operator window is restored in `setup`
        // so its size can be checked against the minimum afterwards.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(WINDOW_STATE_FLAGS)
                .with_denylist(&[output::OUTPUT_LABEL])
                .skip_initial_state("main")
                .build(),
        );
    // Invitation links (app.worship-q.com/j) open the app instead of the router page, and
    // the camera scans an invitation's QR code.
    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_barcode_scanner::init());
    builder
        .setup(|app| {
            #[cfg(desktop)]
            if let Some(window) = app.get_webview_window("main") {
                restore_main_window(&window);
                // Presenting carries on at full speed behind a slideshow on the same screen.
                output::ignore_covering(window.as_ref());
                // Its heartbeats keep their time while it is minimized.
                output::steady_timers(window.as_ref());
                // Its page has the keyboard from the start, so pasting and shortcuts work before
                // the first click. With Tauri's `unstable` feature the page's webview is a child
                // of the window, and wry gives the keyboard only to one that fills it. Focusing
                // the webview, not the window, does not bring the app to the front.
                #[cfg(target_os = "macos")]
                let _ = window.as_ref().set_focus();
                // On Windows its window can be given the keyboard instead, as when it is restored
                // from minimized, and passes it on.
                #[cfg(target_os = "windows")]
                keyboard::pass_to_page(&window);
            }
            let root = app.path().app_data_dir()?;
            app.manage(instances::Instances::start(app.handle().clone(), &root));
            let dir = workspaces::active_dir(&root);
            fs::create_dir_all(dir.join(files::BACKGROUNDS_DIR))?;
            // Only the open workspace's backgrounds and videos are shown, so only its folders
            // are allowed; none are configured in tauri.conf.json.
            app.asset_protocol_scope()
                .allow_directory(dir.join(files::BACKGROUNDS_DIR), true)?;
            // This computer's copies of videos, played by the slideshow (U8).
            fs::create_dir_all(dir.join(media::VIDEOS_DIR))?;
            app.asset_protocol_scope()
                .allow_directory(dir.join(media::VIDEOS_DIR), true)?;
            // Pasted images left from before: their uploads cannot be retried (M2.4).
            pasted_image::clear(&pasted_image::pasted_dir(&dir));
            app.manage(db::AppData::open(dir)?);
            #[cfg(desktop)]
            {
                app.manage(overlay::Overlay::new());
                overlay::start(app.handle());
                app.manage(obs::Obs::new(app.handle().clone()));
            }
            app.manage(lan::Lan::new(app.handle().clone()));
            app.manage(media::Transfers::default());
            app.manage(pasted_files::Checks::default());
            app.manage(power::Power::new());
            // One clipboard read at a time, kept here so a reload of the page cannot start another.
            #[cfg(target_os = "windows")]
            app.manage(clipboard::OneRead::default());
            Ok(())
        })
        // The app's own pages may list audio devices (U24): WebView2 would otherwise show its
        // own prompt, and macOS shows only the system's, once. Everything else as usual.
        // Presented websites are left to the default.
        .on_permission_request(|webview, kind| {
            let own = matches!(webview.label(), "main" | OUTPUT_LABEL);
            match kind {
                tauri::webview::PermissionKind::Microphone if own => {
                    tauri::webview::PermissionResponse::Allow
                }
                _ => tauri::webview::PermissionResponse::Default,
            }
        })
        .on_page_load(|webview, payload| {
            // The page loading again (viewer mode, workspaces) starts the interface afresh,
            // but the LAN server and its connections live here and would outlast it.
            if webview.label() == "main" && payload.event() == PageLoadEvent::Started {
                if let Some(lan) = webview.try_state::<lan::Lan>() {
                    lan.reset();
                }
                #[cfg(desktop)]
                if let Some(obs) = webview.try_state::<obs::Obs>() {
                    obs.reset();
                }
                // The switch is read again by the page that loads, which takes it again.
                if let Some(power) = webview.try_state::<power::Power>() {
                    power.release();
                }
            }
        })
        .on_window_event(|window, event| {
            // Closing the operator window closes the output with it.
            if window.label() == "main" {
                match event {
                    WindowEvent::Destroyed => {
                        if let Some(power) = window.app_handle().try_state::<power::Power>() {
                            power.release();
                        }
                        window.app_handle().exit(0)
                    }
                    // The restored size can arrive in another display's pixels, and the
                    // scale factor is only settled once the window is on its display.
                    #[cfg(desktop)]
                    WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                        grow_to_minimum(window);
                    }
                    _ => {}
                }
            }
            // Closing the output from the system closes the slideshow like the interface does,
            // so it stays closed instead of being opened again.
            #[cfg(desktop)]
            if window.label() == output::OUTPUT_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.app_handle().emit(output::CLOSE_REQUEST_EVENT, ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            db::db_select,
            db::db_batch,
            fonts::list_font_families,
            fonts::font_missing_chars,
            instances::other_instances,
            open_website,
            open_guide,
            open_privacy,
            #[cfg(desktop)]
            output::open_output,
            #[cfg(desktop)]
            output::close_output,
            #[cfg(desktop)]
            output::window_output,
            #[cfg(desktop)]
            output::output_monitor,
            #[cfg(desktop)]
            output::output_mode,
            #[cfg(desktop)]
            output::drag_output,
            #[cfg(desktop)]
            output::output_website,
            #[cfg(desktop)]
            output::monitor_labels,
            #[cfg(desktop)]
            output::output_audio_sink,
            #[cfg(desktop)]
            output::monitor_audio_sink,
            #[cfg(desktop)]
            audio_output::default_audio_output,
            power::keep_display_awake,
            files::import_background,
            files::remove_background_file,
            files::background_path,
            files::make_thumbnail,
            files::export_backup,
            files::restore_backup,
            cloud::upload_background,
            cloud::upload_video_copy,
            cloud::download_background,
            cloud::upload_backup,
            cloud::backup_before_join,
            cloud::computer_name,
            media::file_size,
            pasted_files::check_pasted_files,
            media::upload_media,
            media::download_media,
            media::cancel_transfer,
            media::store_video,
            media::video_location,
            media::list_videos,
            media::remove_video,
            media::open_video,
            media::copy_file,
            media::convert_heic,
            media::remove_converted,
            media::allow_media_file,
            #[cfg(desktop)]
            overlay::overlay_publish,
            #[cfg(desktop)]
            overlay::overlay_status,
            keychain::keychain_set,
            keychain::keychain_get,
            keychain::keychain_delete,
            firewall::firewall_status,
            firewall::firewall_allow,
            clipboard::clipboard_files,
            clipboard::clipboard_image,
            pasted_image::remove_pasted_image,
            lan::lan_status,
            lan::lan_serve,
            lan::lan_stop_serving,
            lan::lan_set_credentials,
            lan::lan_send,
            lan::lan_drop,
            lan::lan_advertise,
            lan::lan_browse,
            lan::lan_connect,
            lan::lan_disconnect,
            #[cfg(desktop)]
            obs::obs_connect,
            #[cfg(desktop)]
            obs::obs_disconnect,
            #[cfg(desktop)]
            obs::obs_request,
            #[cfg(desktop)]
            obs::obs_status,
            #[cfg(desktop)]
            obs::obs_read_config,
            device_name::device_name,
            launch_link::launch_link,
            remote_list::remote_list_read,
            remote_list::remote_list_write,
            workspaces::list_workspaces,
            workspaces::add_workspace,
            workspaces::switch_workspace,
            workspaces::remove_workspace,
            web::fetch_page_start,
            web::youtube_length,
        ])
        .build(tauri::generate_context!())
        .inspect(|_| {
            // After tao has made its scene delegate, before iOS connects the first scene.
            #[cfg(target_os = "ios")]
            launch_link::watch();
        })
        .expect("error while running Worship Q")
        .run(|_, _| {});
}

const WEBSITE: &str = "https://worship-q.com";

/// Opens the app's website in the browser, where the latest version is. The address is fixed
/// here, so the interface cannot be made to open anything else.
#[tauri::command]
fn open_website() -> Result<(), String> {
    open_in_browser(WEBSITE)
}

/// Opens the volunteer guide on the website in the interface language, from the Help menu.
#[tauri::command]
fn open_guide(locale: String) -> Result<(), String> {
    open_in_browser(&website_page(&locale, "guide/"))
}

/// Opens the privacy notice on the website in the interface language, from the notes on what
/// the public server does.
#[tauri::command]
fn open_privacy(locale: String) -> Result<(), String> {
    open_in_browser(&website_page(&locale, "privacy/"))
}

/// A page of the website in the interface language: `zh-Hans`, `zh-Hant`, or English for
/// anything else. Pages are fixed here, so the interface cannot open any other address.
fn website_page(locale: &str, page: &str) -> String {
    let language = match locale {
        "zh-Hans" => "zh-hans/",
        "zh-Hant" => "zh-hant/",
        _ => "",
    };
    format!("{WEBSITE}/{language}{page}")
}

fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = std::process::Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut command = std::process::Command::new("xdg-open");
    command.arg(url).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// The slideshow window's label. Mobile builds have none yet (native apps plan M4).
#[cfg(desktop)]
const OUTPUT_LABEL: &str = output::OUTPUT_LABEL;
#[cfg(mobile)]
const OUTPUT_LABEL: &str = "output";

/// Restores the operator window where it was left, then grows it back to the minimum size.
///
/// The saved size is in physical pixels, so a window saved on a standard display and reopened
/// on a high-density one comes back at a fraction of its size, and macOS does not apply the
/// minimum size to sizes set by the app. The check is repeated on resizes and scale changes
/// (`on_window_event`), because during setup the scale factor can still be the old display's.
#[cfg(desktop)]
fn restore_main_window(window: &tauri::WebviewWindow) {
    let _ = window.restore_state(WINDOW_STATE_FLAGS);
    grow_to_minimum(&window.as_ref().window());
}

/// Grows the operator window to its configured minimum size if it is smaller.
#[cfg(desktop)]
fn grow_to_minimum(window: &tauri::Window) {
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let Some(config) = window
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
    else {
        return;
    };
    let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else {
        return;
    };
    let size = size.to_logical::<f64>(scale);
    let width = size.width.max(config.min_width.unwrap_or(0.0));
    let height = size.height.max(config.min_height.unwrap_or(0.0));
    if width != size.width || height != size.height {
        let _ = window.set_size(LogicalSize::new(width, height));
    }
}

#[cfg(test)]
mod tests {
    use super::website_page;

    #[test]
    fn website_pages_follow_the_interface_language() {
        assert_eq!(
            website_page("en", "privacy/"),
            "https://worship-q.com/privacy/"
        );
        assert_eq!(
            website_page("zh-Hans", "privacy/"),
            "https://worship-q.com/zh-hans/privacy/"
        );
        assert_eq!(
            website_page("zh-Hant", "guide/"),
            "https://worship-q.com/zh-hant/guide/"
        );
        assert_eq!(website_page("fr", "guide/"), "https://worship-q.com/guide/");
    }
}
