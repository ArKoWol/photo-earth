use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use serde::Serialize;
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager};

const FULLSCREEN_EVENT: &str = "photo-earth://fullscreen";
const MENU_TOGGLE_FS: &str = "toggle-fullscreen";

static IS_FULLSCREEN: AtomicBool = AtomicBool::new(false);
static APP: OnceLock<AppHandle> = OnceLock::new();

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FullscreenState {
    fullscreen: bool,
    /// Camera-notch height in CSS px (0 on screens without a notch).
    safe_top: f64,
}

/// NSScreen.safeAreaInsets.top of the screen the main window is on.
#[cfg(target_os = "macos")]
fn notch_height(app: &AppHandle) -> f64 {
    use objc2_app_kit::NSWindow;
    let Some(win) = app.get_webview_window("main") else { return 0.0 };
    let Ok(ptr) = win.ns_window() else { return 0.0 };
    // SAFETY: ns_window() returns a valid NSWindow pointer; we only read from it.
    let window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
    match window.screen() {
        Some(screen) => screen.safeAreaInsets().top,
        None => 0.0,
    }
}

#[cfg(not(target_os = "macos"))]
fn notch_height(_app: &AppHandle) -> f64 {
    0.0
}

fn current_state(app: &AppHandle) -> FullscreenState {
    let fullscreen = IS_FULLSCREEN.load(Ordering::SeqCst);
    FullscreenState {
        fullscreen,
        safe_top: if fullscreen { notch_height(app) } else { 0.0 },
    }
}

fn apply_fullscreen(app: &AppHandle, enable: bool) {
    if IS_FULLSCREEN.load(Ordering::SeqCst) == enable {
        let _ = app.emit(FULLSCREEN_EVENT, current_state(app));
        return;
    }
    let Some(win) = app.get_webview_window("main") else { return };
    if win.set_simple_fullscreen(enable).is_ok() {
        IS_FULLSCREEN.store(enable, Ordering::SeqCst);
        // leaving simple full screen restores the window's style mask, which recreates the
        // traffic-light buttons: re-attach the green button to our full screen
        #[cfg(target_os = "macos")]
        if !enable {
            hook_zoom_button(app);
        }
        let _ = app.emit(FULLSCREEN_EVENT, current_state(app));
    }
}

fn toggle_fullscreen(app: &AppHandle) {
    apply_fullscreen(app, !IS_FULLSCREEN.load(Ordering::SeqCst));
}

#[tauri::command]
fn set_app_fullscreen(app: AppHandle, enabled: bool) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || apply_fullscreen(&a, enabled));
}

#[tauri::command]
fn toggle_app_fullscreen(app: AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || toggle_fullscreen(&a));
}

#[tauri::command]
fn get_fullscreen_state(app: AppHandle) -> FullscreenState {
    current_state(&app)
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let name = app.package_info().name.clone();
    let app_menu = Submenu::with_items(
        app,
        &name,
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(AboutMetadata::default()))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[&MenuItem::with_id(
            app,
            MENU_TOGGLE_FS,
            "Toggle Full Screen",
            true,
            Some("Ctrl+Cmd+F"),
        )?],
    )?;
    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit_menu, &view_menu, &window_menu])
}

/// Redirects the green traffic-light button from native full screen
/// (which keeps content below the notch) to our notch-covering full screen.
#[cfg(target_os = "macos")]
fn hook_zoom_button(app: &AppHandle) {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{define_class, msg_send, sel, MainThreadOnly};
    use objc2_app_kit::{NSWindow, NSWindowButton, NSWindowCollectionBehavior};
    use objc2_foundation::{MainThreadMarker, NSObject};

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "PhotoEarthZoomTarget"]
        struct ZoomTarget;

        impl ZoomTarget {
            #[unsafe(method(toggleNotchFullscreen:))]
            fn toggle_notch_fullscreen(&self, _sender: Option<&AnyObject>) {
                if let Some(app) = APP.get() {
                    toggle_fullscreen(app);
                }
            }
        }
    );

    let Some(mtm) = MainThreadMarker::new() else { return };
    let Some(win) = app.get_webview_window("main") else { return };
    let Ok(ptr) = win.ns_window() else { return };
    // SAFETY: valid NSWindow pointer owned by tao for the window's lifetime.
    let window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
    let Some(button) = window.standardWindowButton(NSWindowButton::ZoomButton) else { return };

    // Keep the window's native full-screen capability so macOS draws the standard
    // green-button glyph (FullScreenNone shows a "not available" glyph); the button's
    // action is redirected below, so it still enters our notch-covering full screen.
    let behavior = window.collectionBehavior();
    window.setCollectionBehavior(
        (behavior - NSWindowCollectionBehavior::FullScreenNone)
            | NSWindowCollectionBehavior::FullScreenPrimary,
    );

    let target: Retained<ZoomTarget> = unsafe { msg_send![mtm.alloc::<ZoomTarget>(), init] };
    unsafe {
        button.setTarget(Some(&target));
        button.setAction(Some(sel!(toggleNotchFullscreen:)));
    }
    // Buttons hold their target weakly: keep it alive for the app's lifetime.
    std::mem::forget(target);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            set_app_fullscreen,
            toggle_app_fullscreen,
            get_fullscreen_state
        ])
        .menu(|app| build_menu(app))
        .on_menu_event(|app, event| {
            if event.id().as_ref() == MENU_TOGGLE_FS {
                toggle_fullscreen(app);
            }
        })
        .setup(|app| {
            let _ = APP.set(app.handle().clone());
            #[cfg(target_os = "macos")]
            hook_zoom_button(app.handle());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Photo Earth");
}
