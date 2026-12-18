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
    // never leave the menu bar pinned across tao's own presentation-options handling
    #[cfg(target_os = "macos")]
    if !enable {
        menubar::unpin_here();
    }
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

/// Menu bar reveal tracking: while the auto-hidden menu bar slides, status-item windows (layer 25) slide with it.
#[cfg(target_os = "macos")]
mod menubar {
    use std::ffi::c_void;
    use std::sync::atomic::Ordering;
    use std::time::Duration;

    use std::sync::atomic::AtomicBool;
    use std::sync::Mutex;

    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSApplicationPresentationOptions as Opt};
    use tauri::Emitter;

    static PINNED: AtomicBool = AtomicBool::new(false);
    static SAVED: Mutex<Option<Opt>> = Mutex::new(None);
    const STRIP: f64 = 28.0;

    /// Main thread only: keep the menu bar visible by dropping its auto-hide bits.
    fn pin_main(mtm: MainThreadMarker) {
        if PINNED.load(Ordering::SeqCst) || !super::IS_FULLSCREEN.load(Ordering::SeqCst) {
            return;
        }
        let app = NSApplication::sharedApplication(mtm);
        if !app.isActive() {
            return;
        }
        let cur = app.presentationOptions();
        let mut new = cur & !(Opt::AutoHideMenuBar | Opt::HideMenuBar);
        if !new.intersects(Opt::HideDock | Opt::AutoHideDock) {
            new |= Opt::AutoHideDock;
        }
        if let Ok(mut g) = SAVED.lock() {
            *g = Some(cur);
        }
        PINNED.store(true, Ordering::SeqCst);
        app.setPresentationOptions(new);
    }

    fn unpin_main(mtm: MainThreadMarker) {
        if !PINNED.swap(false, Ordering::SeqCst) {
            return;
        }
        let saved = SAVED.lock().ok().and_then(|mut g| g.take());
        if let Some(opts) = saved {
            NSApplication::sharedApplication(mtm).setPresentationOptions(opts);
        }
    }

    /// Restore the remembered options right now if called on the main thread.
    pub fn unpin_here() {
        if let Some(mtm) = MainThreadMarker::new() {
            unpin_main(mtm);
        }
    }

    fn dispatch(pin: bool) {
        if let Some(app) = super::APP.get() {
            let _ = app.run_on_main_thread(move || {
                if let Some(mtm) = MainThreadMarker::new() {
                    if pin {
                        pin_main(mtm);
                    } else {
                        unpin_main(mtm);
                    }
                }
            });
        }
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct CGPoint {
        x: f64,
        y: f64,
    }
    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct CGSize {
        width: f64,
        height: f64,
    }
    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFArrayGetCount(a: *const c_void) -> isize;
        fn CFArrayGetValueAtIndex(a: *const c_void, i: isize) -> *const c_void;
        fn CFDictionaryGetValue(d: *const c_void, key: *const c_void) -> *const c_void;
        fn CFNumberGetValue(n: *const c_void, ty: isize, out: *mut c_void) -> u8;
        fn CFRelease(o: *const c_void);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        static kCGWindowLayer: *const c_void;
        static kCGWindowBounds: *const c_void;
        fn CGWindowListCopyWindowInfo(option: u32, window: u32) -> *const c_void;
        fn CGEventCreate(source: *const c_void) -> *const c_void;
        fn CGEventGetLocation(event: *const c_void) -> CGPoint;
        fn CGMainDisplayID() -> u32;
        fn CGDisplayBounds(display: u32) -> CGRect;
        fn CGRectMakeWithDictionaryRepresentation(d: *const c_void, rect: *mut CGRect) -> u8;
    }

    const ON_SCREEN_ONLY: u32 = 1 << 0;
    const EXCLUDE_DESKTOP: u32 = 1 << 4;
    const NUMBER_SINT32: isize = 3;
    const STATUS_LAYER: i32 = 25;

    fn mouse_y() -> Option<f64> {
        // SAFETY: Create-rule object, released below; null checked.
        unsafe {
            let ev = CGEventCreate(std::ptr::null());
            if ev.is_null() {
                return None;
            }
            let p = CGEventGetLocation(ev);
            CFRelease(ev);
            Some(p.y)
        }
    }

    /// Returns (fraction, height) of the visible part of the menu bar, if any status window is on screen.
    fn reveal() -> Option<(f64, f64)> {
        // SAFETY: all CF objects obtained via Get are not released; the list (Copy rule) is released at the end.
        unsafe {
            let display = CGMainDisplayID();
            let db = CGDisplayBounds(display);
            let list = CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | EXCLUDE_DESKTOP, 0);
            if list.is_null() {
                return None;
            }
            let mut best: Option<(f64, f64)> = None;
            let n = CFArrayGetCount(list);
            for i in 0..n {
                let dict = CFArrayGetValueAtIndex(list, i);
                if dict.is_null() {
                    continue;
                }
                let layer = CFDictionaryGetValue(dict, kCGWindowLayer);
                let mut l: i32 = -1;
                if layer.is_null() || CFNumberGetValue(layer, NUMBER_SINT32, &mut l as *mut i32 as *mut c_void) == 0 || l != STATUS_LAYER {
                    continue;
                }
                let bd = CFDictionaryGetValue(dict, kCGWindowBounds);
                if bd.is_null() {
                    continue;
                }
                let mut r = CGRect::default();
                if CGRectMakeWithDictionaryRepresentation(bd, &mut r) == 0 {
                    continue;
                }
                let (x, y, h) = (r.origin.x, r.origin.y, r.size.height);
                if !(x.is_finite() && y.is_finite() && h.is_finite()) {
                    continue;
                }
                if x < db.origin.x || x > db.origin.x + db.size.width || y > 0.5 {
                    continue;
                }
                let h = if h >= 1.0 { h } else { 24.0 };
                let f = ((y + h) / h).clamp(0.0, 1.0);
                if best.is_none_or(|(bf, _)| f > bf) {
                    best = Some((f, h));
                }
            }
            CFRelease(list);
            best
        }
    }

    pub fn start() {
        let trace = std::env::var("PHOTO_EARTH_MENUBAR_TRACE").is_ok_and(|v| v == "1");
        let _ = std::thread::Builder::new().name("menubar-watch".into()).spawn(move || {
            let mut last_f = 0.0_f64;
            let mut last_h = 24.0_f64;
            let mut want_pin = false;
            loop {
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let fullscreen = super::IS_FULLSCREEN.load(Ordering::SeqCst);
                    if !fullscreen && last_f == 0.0 {
                        std::thread::sleep(Duration::from_millis(250));
                        return;
                    }
                    let my = mouse_y();
                    let hot = fullscreen && (my.is_some_and(|y| y <= 40.0) || last_f > 0.0 || want_pin);
                    let (f, h) = if hot {
                        reveal().unwrap_or((0.0, last_h))
                    } else {
                        (0.0, last_h)
                    };
                    if (f - last_f).abs() > 0.001 || (h - last_h).abs() > 0.001 {
                        last_f = f;
                        last_h = h;
                        if trace {
                            eprintln!("[menubar] fraction={f:.3} height={h}");
                        }
                        if let Some(app) = super::APP.get() {
                            let _ = app.emit("photo-earth://menubar", serde_json::json!({ "fraction": f, "height": h }));
                        }
                    }
                    let edge = last_h + STRIP;
                    let next = if !fullscreen {
                        false
                    } else if want_pin {
                        my.is_some_and(|y| y <= edge + 6.0)
                    } else {
                        last_f >= 0.99 && my.is_some_and(|y| y <= edge + 2.0)
                    };
                    if next != want_pin || (!fullscreen && PINNED.load(Ordering::SeqCst)) {
                        want_pin = next;
                        dispatch(next);
                    }
                    std::thread::sleep(Duration::from_millis(if hot { 8 } else { 50 }));
                }));
            }
        });
    }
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
            #[cfg(target_os = "macos")]
            menubar::start();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Photo Earth");
}
