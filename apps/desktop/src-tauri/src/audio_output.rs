//! The name of the system's default audio output, where a presented website or YouTube video
//! plays: its webview has no output of its own to choose. Asked of the system rather than of
//! a page, so it needs no microphone permission and opens no device.

/// The default output's name; null when there is none or it cannot be read. Off the main
/// thread, as the system may be slow to answer while devices come and go.
#[tauri::command(async)]
pub fn default_audio_output() -> Option<String> {
    let name = system::default_output_name()?;
    let name = name.trim();
    (!name.is_empty()).then(|| name.to_string())
}

#[cfg(target_os = "macos")]
mod system {
    use objc2::rc::Retained;
    use objc2_foundation::NSString;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::ptr::{null, null_mut};

    #[repr(C)]
    struct PropertyAddress {
        selector: u32,
        scope: u32,
        element: u32,
    }

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyData(
            object: u32,
            address: *const PropertyAddress,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
            data: *mut c_void,
        ) -> i32;
    }

    const SYSTEM_OBJECT: u32 = 1;
    const UNKNOWN_OBJECT: u32 = 0;
    const DEFAULT_OUTPUT_DEVICE: u32 = u32::from_be_bytes(*b"dOut");
    const OBJECT_NAME: u32 = u32::from_be_bytes(*b"lnam");
    const SCOPE_GLOBAL: u32 = u32::from_be_bytes(*b"glob");

    /// Reads one property into `value`, whose type must be the property's own.
    unsafe fn read<T>(object: u32, selector: u32, value: &mut T) -> bool {
        let address = PropertyAddress {
            selector,
            scope: SCOPE_GLOBAL,
            element: 0,
        };
        let mut size = size_of::<T>() as u32;
        let status = AudioObjectGetPropertyData(
            object,
            &address,
            0,
            null(),
            &mut size,
            value as *mut T as *mut c_void,
        );
        status == 0 && size as usize == size_of::<T>()
    }

    pub fn default_output_name() -> Option<String> {
        let mut device = UNKNOWN_OBJECT;
        let mut name: *mut NSString = null_mut();
        // SAFETY: the first property is an `AudioObjectID` and the second a `CFString`, which
        // is toll-free bridged to `NSString` and is the caller's to release.
        unsafe {
            if !read(SYSTEM_OBJECT, DEFAULT_OUTPUT_DEVICE, &mut device) || device == UNKNOWN_OBJECT
            {
                return None;
            }
            if !read(device, OBJECT_NAME, &mut name) {
                return None;
            }
            Retained::from_raw(name).map(|name| name.to_string())
        }
    }
}

#[cfg(target_os = "windows")]
mod system {
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
        STGM_READ,
    };

    pub fn default_output_name() -> Option<String> {
        // SAFETY: COM is started on this thread for these calls, and what they return is
        // dropped in `read` before it is stopped. A thread that had it in another mode can
        // use it as it is, and must not stop it.
        unsafe {
            let started = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            let name = read().ok();
            if started {
                CoUninitialize();
            }
            name
        }
    }

    unsafe fn read() -> windows::core::Result<String> {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let properties = device.OpenPropertyStore(STGM_READ)?;
        Ok(properties.GetValue(&PKEY_Device_FriendlyName)?.to_string())
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod system {
    pub fn default_output_name() -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A computer without an output, as in CI, has no name; one with an output never has an
    /// empty one. Reading it again and again, as the preview does, is safe.
    #[test]
    fn reads_a_name_or_nothing_every_time() {
        for _ in 0..50 {
            if let Some(name) = default_audio_output() {
                assert!(!name.is_empty());
                assert_eq!(name, name.trim());
            }
        }
        println!("default output: {:?}", default_audio_output());
    }
}
