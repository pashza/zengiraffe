// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

struct AutostartFlag(bool);

#[tauri::command]
fn is_autostart(state: tauri::State<AutostartFlag>) -> bool {
    state.0
}

fn launched_via_autostart() -> bool {
    std::env::args().any(|a| a == "--autostart" || a == "-autostart")
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn main() {
    let hide_on_start = launched_via_autostart();

    tauri::Builder::default()
        .manage(AutostartFlag(hide_on_start))
        .invoke_handler(tauri::generate_handler![is_autostart])
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            // Extra args when the OS launches us at login → tray-only start
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_os::init())
        .setup(move |app| {
            let handle = app.handle().clone();
            let icon = handle.default_window_icon().unwrap().clone();
            let quit = tauri::menu::MenuItem::with_id(&handle, "quit", "Quit", true, None::<&str>)?;
            let show = tauri::menu::MenuItem::with_id(
                &handle,
                "show",
                "Show Zen Giraffe",
                true,
                None::<&str>,
            )?;
            let menu = tauri::menu::Menu::with_items(&handle, &[&show, &quit])?;
            let _tray = TrayIconBuilder::new()
                .icon(icon)
                .menu(&menu)
                .tooltip("Zen Giraffe")
                .show_menu_on_left_click(cfg!(target_os = "macos"))
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| match event {
                    #[cfg(not(target_os = "macos"))]
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } => {
                        show_main(tray.app_handle());
                    }
                    TrayIconEvent::DoubleClick { .. } => {
                        show_main(tray.app_handle());
                    }
                    _ => {}
                })
                .build(app)?;

            if let Some(w) = app.get_webview_window("main") {
                // Autostart: stay in tray (no main window flash)
                if hide_on_start {
                    let _ = w.hide();
                }

                let w2 = w.clone();
                w.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        let _ = w2.hide();
                        api.prevent_close();
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
