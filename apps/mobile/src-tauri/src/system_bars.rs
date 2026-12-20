//! The status bar (and Android's navigation bar) in step with the app's theme. The app draws under them
//! (edge to edge), so their icons must contrast with the page: dark icons on the light theme, light
//! icons on the dark one. The page tells us whenever its theme changes (mobile.ts); Tauri's own
//! `set_theme` does nothing on phones, so this reaches the system directly.
use tauri::WebviewWindow;

/// The page's theme changed: `dark` is whether it's now dark.
#[tauri::command]
pub fn set_system_bars(window: WebviewWindow, dark: bool) -> Result<(), String> {
    set(&window, dark)
}

/// Android: light or dark icons for both bars, through the platform's own APIs (no AndroidX), on the
/// activity's UI thread.
#[cfg(target_os = "android")]
fn set(window: &WebviewWindow, dark: bool) -> Result<(), String> {
    window
        .with_webview(move |webview| {
            webview.jni_handle().exec(move |env, activity, _| {
                if let Err(e) = android_bars(env, activity, dark) {
                    // A JNI exception would otherwise stay pending and break the next call.
                    let _ = env.exception_clear();
                    eprintln!("Couldn't set the system bars: {e}");
                }
            });
        })
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
fn android_bars(env: &mut jni::JNIEnv, activity: &jni::objects::JObject, dark: bool) -> jni::errors::Result<()> {
    use jni::objects::JValue;
    // WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | APPEARANCE_LIGHT_NAVIGATION_BARS: dark icons.
    const LIGHT_BARS: i32 = 0x8 | 0x10;
    // View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR, before Android 11.
    const LIGHT_FLAGS: i32 = 0x2000 | 0x10;
    let sdk = env.get_static_field("android/os/Build$VERSION", "SDK_INT", "I")?.i()?;
    let window = env.call_method(activity, "getWindow", "()Landroid/view/Window;", &[])?.l()?;
    if sdk >= 30 {
        let controller = env.call_method(&window, "getInsetsController", "()Landroid/view/WindowInsetsController;", &[])?.l()?;
        if !controller.is_null() {
            let appearance = if dark { 0 } else { LIGHT_BARS };
            env.call_method(&controller, "setSystemBarsAppearance", "(II)V", &[JValue::Int(appearance), JValue::Int(LIGHT_BARS)])?;
        }
    } else {
        let decor = env.call_method(&window, "getDecorView", "()Landroid/view/View;", &[])?.l()?;
        let flags = env.call_method(&decor, "getSystemUiVisibility", "()I", &[])?.i()?;
        let flags = if dark { flags & !LIGHT_FLAGS } else { flags | LIGHT_FLAGS };
        env.call_method(&decor, "setSystemUiVisibility", "(I)V", &[JValue::Int(flags)])?;
    }
    Ok(())
}

/// iOS: the window's light or dark style, which the status bar (and the keyboard) follow. It overrides
/// the app-wide Light set in Info.ios.plist, which covers launch, before the page has said anything.
#[cfg(target_os = "ios")]
fn set(window: &WebviewWindow, dark: bool) -> Result<(), String> {
    window
        .with_webview(move |webview| unsafe {
            use objc2::{msg_send, runtime::AnyObject};
            let controller = webview.view_controller() as *mut AnyObject;
            let Some(controller) = controller.as_ref() else { return };
            // UIUserInterfaceStyle: 1 light, 2 dark.
            let style: isize = if dark { 2 } else { 1 };
            let view: *mut AnyObject = msg_send![controller, view];
            let ui_window: *mut AnyObject = match view.as_ref() {
                Some(view) => msg_send![view, window],
                None => std::ptr::null_mut(),
            };
            match ui_window.as_ref() {
                Some(ui_window) => {
                    let _: () = msg_send![ui_window, setOverrideUserInterfaceStyle: style];
                }
                None => {
                    let _: () = msg_send![controller, setOverrideUserInterfaceStyle: style];
                }
            }
            let _: () = msg_send![controller, setNeedsStatusBarAppearanceUpdate];
        })
        .map_err(|e| e.to_string())
}

/// Desktop builds of this crate (tests, `cargo check`): nothing to do.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn set(_window: &WebviewWindow, _dark: bool) -> Result<(), String> {
    Ok(())
}
