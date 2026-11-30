//! The invitation link that started the iPhone or iPad app (native apps plan M3.7).
//!
//! With the scene lifecycle (iOS 27's SDK), UIKit gives a link that starts the app only in
//! the first scene's connection options, which tao reads from 0.38 on. Tauri 2 uses tao
//! 0.37, which drops it, so the app opened its last workspace instead. This wraps tao's
//! `scene:willConnectToSession:options:`, keeps the link, then calls tao's own. Links that
//! arrive while the app runs come through the deep-link plugin, as before.
//!
//! Remove this, `launchLink` and its use in `links.ts` once Tauri uses tao 0.38 or later.

use std::sync::Mutex;

static LINK: Mutex<Option<String>> = Mutex::new(None);

/// The link that started the app, if any; always none away from iOS. Like the plugin's
/// `getCurrent`, it answers the same each time, so reloading the page changes nothing.
#[tauri::command]
pub fn launch_link() -> Option<String> {
    LINK.lock().ok()?.clone()
}

/// Wraps tao's scene delegate. Call it once tao has registered the class (when the app is
/// built) and before the app runs.
#[cfg(target_os = "ios")]
pub fn watch() {
    ios::watch();
}

#[cfg(target_os = "ios")]
mod ios {
    use super::LINK;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{msg_send, sel};
    use objc2_foundation::NSString;
    use std::sync::OnceLock;

    type Connect = unsafe extern "C-unwind" fn(
        *mut AnyObject,
        Sel,
        *mut AnyObject,
        *mut AnyObject,
        *mut AnyObject,
    );

    static TAO: OnceLock<Connect> = OnceLock::new();

    pub fn watch() {
        let Some(method) = AnyClass::get(c"TaoSceneDelegate")
            .and_then(|class| class.instance_method(sel!(scene:willConnectToSession:options:)))
        else {
            eprintln!("tao's scene delegate was not found: a link cannot start the app");
            return;
        };
        // SAFETY: the method takes a scene, a session and its options, and returns nothing.
        // This runs on the main thread before UIKit starts, so nothing calls it meanwhile.
        unsafe {
            let tao = std::mem::transmute::<Imp, Connect>(method.implementation());
            if TAO.set(tao).is_ok() {
                method.set_implementation(std::mem::transmute::<Connect, Imp>(connect));
            }
        }
    }

    unsafe extern "C-unwind" fn connect(
        this: *mut AnyObject,
        selector: Sel,
        scene: *mut AnyObject,
        session: *mut AnyObject,
        options: *mut AnyObject,
    ) {
        // Before tao's own, which makes the page that asks for it.
        if let Some(link) = unsafe { link_in(options) } {
            if let Ok(mut kept) = LINK.lock() {
                // Only the link that started the app.
                kept.get_or_insert(link);
            }
        }
        if let Some(tao) = TAO.get() {
            unsafe { tao(this, selector, scene, session, options) };
        }
    }

    /// The universal link in a scene's connection options. UIKit may give nil for any of
    /// these, whatever its headers say, so each is optional.
    unsafe fn link_in(options: *mut AnyObject) -> Option<String> {
        if options.is_null() {
            return None;
        }
        unsafe {
            let activities: Option<Retained<AnyObject>> = msg_send![options, userActivities];
            let all: Option<Retained<AnyObject>> = msg_send![&*activities?, allObjects];
            let all = all?;
            let count: usize = msg_send![&*all, count];
            (0..count).find_map(|index| {
                let activity: Option<Retained<AnyObject>> = msg_send![&*all, objectAtIndex: index];
                let url: Option<Retained<AnyObject>> = msg_send![&*activity?, webpageURL];
                let text: Option<Retained<NSString>> = msg_send![&*url?, absoluteString];
                text.map(|text| text.to_string())
            })
        }
    }
}
