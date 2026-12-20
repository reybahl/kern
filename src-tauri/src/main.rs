#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod files;
use tauri::{
    menu::{Menu, SubmenuBuilder},
    Emitter, Manager,
};

#[tauri::command]
fn clipboard(text: String, html: Option<String>) -> Result<(), String> {
    let mut board = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    if let Some(html) = html {
        board.set_html(html, Some(text))
    } else {
        board.set_text(text)
    }
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn finish(app: tauri::AppHandle) {
    app.exit(0)
}

fn main() {
    #[cfg(feature = "bench")]
    println!("KERN_PHASE main");
    let routes = files::Routes::default();
    files::queue(
        std::env::args().collect(),
        std::env::current_dir().unwrap_or_default(),
        &routes,
    );
    let builder = tauri::Builder::default()
        .manage(routes)
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            files::queue(args, cwd.into(), &app.state::<files::Routes>());
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
                let _ = w.emit("route", ());
            }
        }))
        .manage(files::Workspace::default())
        .menu(|app| {
            let menu = Menu::default(app)?;
            // Cmd+W closes a tab. Only the red window button should close the window directly.
            #[cfg(target_os = "macos")]
            for item in menu.items()? {
                if let Some(sub) = item.as_submenu() {
                    if sub.text()? == "File" {
                        sub.remove_at(0)?;
                        sub.append(&tauri::menu::MenuItem::with_id(
                            app,
                            "close",
                            "Close Tab",
                            true,
                            Some("CmdOrCtrl+W"),
                        )?)?;
                    }
                    if sub.text()? == "Edit" {
                        for (index, id, title, key) in [
                            (0, "undo", "Undo", "CmdOrCtrl+Z"),
                            (1, "redo", "Redo", "CmdOrCtrl+Shift+Z"),
                        ] {
                            sub.remove_at(index)?;
                            sub.insert(
                                &tauri::menu::MenuItem::with_id(app, id, title, true, Some(key))?,
                                index,
                            )?;
                        }
                    }
                    if sub.text()? == "Window" {
                        sub.remove_at(3)?;
                    }
                }
            }
            let actions = SubmenuBuilder::new(app, "Markdown")
                .text("new", "New Draft")
                .text("templates", "New from Template…")
                .separator()
                .text("file", "Open File…")
                .text("pick", "Open Folder…")
                .text("close-folder", "Close Folder")
                .text("save", "Save")
                .text("rename", "Rename File…")
                .text("delete", "Delete File…")
                .text("trash", "Restore Deleted File…")
                .separator()
                .text("mode", "Cycle View")
                .text("commands", "Command Palette…")
                .text("copy", "Copy As…")
                .text("keys", "Keyboard Shortcuts")
                .build()?;
            menu.insert(&actions, 2)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            let _ = app.emit("menu-action", event.id().0.clone());
        });
    #[cfg(not(feature = "bench"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        files::folder,
        files::trash::trash_file,
        files::trash::restore_file,
        files::trash::trash_entries,
        files::comments,
        files::install_cli,
        files::release_document,
        files::bind_document,
        files::save_as,
        files::read,
        files::image,
        files::store_image,
        files::save,
        files::rename_file,
        files::refresh,
        clipboard,
        finish
    ]);
    #[cfg(feature = "bench")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        files::folder,
        files::trash::trash_file,
        files::trash::restore_file,
        files::trash::trash_entries,
        files::comments,
        files::install_cli,
        files::release_document,
        files::bind_document,
        files::save_as,
        files::read,
        files::image,
        files::store_image,
        files::save,
        files::rename_file,
        files::refresh,
        clipboard,
        finish,
        report,
        files::inventory,
        files::choice,
        scenario,
        native_input
    ]);
    let context = tauri::generate_context!();
    #[cfg(feature = "bench")]
    let context = {
        let mut context = context;
        // Keep the benchmark clock running when another window covers the test WebView.
        context.config_mut().app.windows[0].background_throttling =
            Some(tauri::utils::config::BackgroundThrottlingPolicy::Disabled);
        context.config_mut().identifier = "app.kern.benchmark".into();
        context
    };
    #[cfg(feature = "bench")]
    println!("KERN_PHASE builder");
    builder
        .build(context)
        .expect("Kern failed to start")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let routes = app.state::<files::Routes>();
                if let Ok(mut queue) = routes.0.lock() {
                    queue.extend(urls.iter().filter_map(|url| url.to_file_path().ok()));
                }
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.set_focus();
                    let _ = w.emit("route", ());
                }
            }
            tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } => {
                api.prevent_exit();
                let _ = app.emit("request-quit", ());
            }
            tauri::RunEvent::WindowEvent {
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } => {
                api.prevent_close();
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.emit("request-quit", ());
                }
            }
            _ => {}
        });
}
#[cfg(feature = "bench")]
#[tauri::command]
fn report(data: serde_json::Value) -> bool {
    if scenario() == "os" {
        if let Some(root) = std::env::var_os("KERN_FIXTURE")
            .map(std::path::PathBuf::from)
            .filter(|p| {
                p.file_name()
                    .is_some_and(|s| s.to_string_lossy().starts_with("kern-flow-"))
            })
        {
            use std::io::Write;
            if let Ok(mut f) = std::fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(root.join(".report"))
            {
                let _ = writeln!(f, "{data}");
            }
        }
    }
    println!("KERN_BENCH {data}");
    std::env::var_os("KERN_CHECK_NATIVE").is_some()
}

#[cfg(feature = "bench")]
#[tauri::command]
fn scenario() -> String {
    std::env::var("KERN_FLOW").unwrap_or_default()
}
#[cfg(feature = "bench")]
#[tauri::command]
fn native_input(
    window: tauri::WebviewWindow,
    kind: i32,
    x: f64,
    y: f64,
    dx: i32,
    dy: i32,
) -> Result<i32, String> {
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn kern_input(
                window: *mut std::ffi::c_void,
                kind: i32,
                x: f64,
                y: f64,
                dx: i32,
                dy: i32,
            ) -> i32;
        }
        if scenario().is_empty() {
            return Err("No test suite selected".into());
        }
        let handle = window.ns_window().map_err(|e| e.to_string())?;
        // Synchronous commands run on the main thread and the handle stays owned by the window.
        Ok(unsafe { kern_input(handle, kind, x, y, dx, dy) })
    }
    #[cfg(not(target_os = "macos"))]
    Err("macOS only".into())
}
