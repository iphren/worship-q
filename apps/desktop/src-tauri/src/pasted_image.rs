//! Saving a pasted image as a PNG in the workspace's own `pasted` folder (pasting media M2.1,
//! C9). The clipboard gives an encoded image: PNG where the copying app offers one, else TIFF
//! on a Mac or a device-independent bitmap (`CF_DIBV5`) on Windows. Its pixel size is read
//! from its header and checked before anything is decoded, and the decoder is held to that
//! size, so a damaged or huge image never takes more memory than a 100-megapixel one.
//! Transparency is kept where the image has it. A file that could not be written whole is
//! removed. Only the path, size and dimensions go back to the page, never the pixels (C9).
//!
//! What the clipboard gives cannot be limited before it is copied: macOS hands over the
//! whole encoded image, and Windows has the copying app make it first (M0.3). Only the
//! encoded size is checked then, before this copy.

use image::codecs::bmp::BmpDecoder;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use serde::Serialize;
use std::fs;
use std::io::{BufWriter, Cursor};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// The workspace's folder for pasted images, deleted with the workspace (`FIRST_DIRS`).
pub const PASTED_DIR: &str = "pasted";
/// The most pixels a pasted image may have (media uploads plan, U13).
pub const MAX_PIXELS: u64 = 100_000_000;
/// The largest encoded image read from the clipboard: a 100-megapixel bitmap is about 400 MB.
pub const MAX_ENCODED: usize = 420 * 1024 * 1024;

/// An image as the clipboard gave it.
#[derive(Debug)]
pub enum Encoded {
    Png(Vec<u8>),
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Tiff(Vec<u8>),
    /// A bitmap with its header but no file header, as `CF_DIB` and `CF_DIBV5` are.
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    Dib(Vec<u8>),
    /// Over `MAX_ENCODED`: not copied at all.
    #[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
    Oversized,
}

/// A saved image: its path, its size on disk, and its pixel size.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedImage {
    pub path: String,
    pub bytes: u64,
    pub width: u32,
    pub height: u32,
}

/// Why a pasted image was not saved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImageError {
    /// Over the pixel or encoded size limit.
    TooLarge,
    /// Damaged, or a kind that cannot be read.
    Unreadable,
    /// It could not be written.
    Failed(String),
}

impl ImageError {
    /// What the interface is told.
    pub fn code(&self) -> String {
        match self {
            Self::TooLarge => "image-too-large".into(),
            Self::Unreadable => "image-unreadable".into(),
            Self::Failed(message) => format!("failed:{message}"),
        }
    }
}

/// Decodes `encoded`, refusing it before decoding if it is too large, and saves it as a PNG
/// in `dir`, which is made if needed.
pub fn save(encoded: Encoded, dir: &Path) -> Result<SavedImage, ImageError> {
    let image = decode(encoded)?;
    let (width, height) = (image.width(), image.height());
    fs::create_dir_all(dir).map_err(|e| ImageError::Failed(e.to_string()))?;
    let name = file_name();
    let path = dir.join(&name);
    let part = dir.join(format!("{name}.part"));
    let written = write_png(&image, &part)
        .and_then(|()| fs::rename(&part, &path).map_err(|e| ImageError::Failed(e.to_string())));
    if let Err(error) = written {
        let _ = fs::remove_file(&part);
        return Err(error);
    }
    let bytes = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    Ok(SavedImage {
        path: path.to_string_lossy().into_owned(),
        bytes,
        width,
        height,
    })
}

fn write_png(image: &DynamicImage, path: &Path) -> Result<(), ImageError> {
    let file = fs::File::create(path).map_err(|e| ImageError::Failed(e.to_string()))?;
    let mut out = BufWriter::new(file);
    image
        .write_to(&mut out, ImageFormat::Png)
        .map_err(|e| ImageError::Failed(e.to_string()))?;
    out.into_inner()
        .map_err(|e| ImageError::Failed(e.to_string()))?
        .sync_all()
        .map_err(|e| ImageError::Failed(e.to_string()))
}

/// A name no other pasted image has: the time, then a count for pastes in the same moment.
fn file_name() -> String {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    format!("{millis}-{count}.png")
}

/// The decoded image, checked against the limits from its header before decoding.
pub fn decode(encoded: Encoded) -> Result<DynamicImage, ImageError> {
    let bytes = match &encoded {
        Encoded::Png(b) | Encoded::Tiff(b) | Encoded::Dib(b) => b.len(),
        Encoded::Oversized => return Err(ImageError::TooLarge),
    };
    if bytes > MAX_ENCODED {
        return Err(ImageError::TooLarge);
    }
    match encoded {
        Encoded::Png(data) => decode_with(reader(data, ImageFormat::Png)?),
        Encoded::Tiff(data) => decode_with(reader(data, ImageFormat::Tiff)?),
        Encoded::Dib(data) => {
            let bmp = with_file_header(data).ok_or(ImageError::Unreadable)?;
            let decoder = BmpDecoder::new(Cursor::new(bmp)).map_err(|_| unreadable())?;
            decode_with(decoder)
        }
        Encoded::Oversized => Err(ImageError::TooLarge),
    }
}

/// A bitmap file made from a clipboard bitmap, with a file header that says where its pixels
/// start. The decoder cannot work this out alone: with a V5 header, as `CF_DIBV5` has, the
/// colour masks are inside the header, but read without a file header the decoder expects
/// them after it.
fn with_file_header(dib: Vec<u8>) -> Option<Vec<u8>> {
    let u32_at = |at: usize| -> Option<u32> {
        Some(u32::from_le_bytes(dib.get(at..at + 4)?.try_into().ok()?))
    };
    let header = usize::try_from(u32_at(0)?).ok()?;
    if header < 40 || header > dib.len() {
        return None;
    }
    let bits = u16::from_le_bytes(dib.get(14..16)?.try_into().ok()?);
    let compression = u32_at(16)?;
    let used = u32_at(32)?;
    // Masks after a 40-byte header: three for BI_BITFIELDS, four for BI_ALPHABITFIELDS.
    let masks = match (header, compression) {
        (40, 3) => 12,
        (40, 6) => 16,
        _ => 0,
    };
    let colours = if used > 0 {
        used as usize
    } else if bits <= 8 {
        1usize << bits
    } else {
        0
    };
    let pixels = 14 + header + masks + colours.checked_mul(4)?;
    let total = u32::try_from(14 + dib.len()).ok()?;
    let mut file = Vec::with_capacity(14 + dib.len());
    file.extend_from_slice(b"BM");
    file.extend_from_slice(&total.to_le_bytes());
    file.extend_from_slice(&[0; 4]);
    file.extend_from_slice(&u32::try_from(pixels).ok()?.to_le_bytes());
    file.extend_from_slice(&dib);
    Some(file)
}

fn unreadable() -> ImageError {
    ImageError::Unreadable
}

fn reader(data: Vec<u8>, format: ImageFormat) -> Result<impl ImageDecoder + 'static, ImageError> {
    let mut reader = ImageReader::with_format(Cursor::new(data), format);
    reader.no_limits();
    reader.into_decoder().map_err(|_| unreadable())
}

fn decode_with(mut decoder: impl ImageDecoder) -> Result<DynamicImage, ImageError> {
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 {
        return Err(ImageError::Unreadable);
    }
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(ImageError::TooLarge);
    }
    // Held to the size the header gave: at most 16 bytes a pixel, for 16-bit RGBA, plus room
    // for the decoder's own buffers.
    let mut limits = Limits::default();
    limits.max_image_width = Some(width);
    limits.max_image_height = Some(height);
    limits.max_alloc = Some(u64::from(width) * u64::from(height) * 16 + 64 * 1024 * 1024);
    decoder
        .set_limits(limits)
        .map_err(|_| ImageError::TooLarge)?;
    DynamicImage::from_decoder(decoder).map_err(|e| match e {
        image::ImageError::Limits(_) => ImageError::TooLarge,
        _ => ImageError::Unreadable,
    })
}

/// The workspace's `pasted` folder.
pub fn pasted_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(PASTED_DIR)
}

/// Whether `name` is one `save` gives, finished or not: `<millis>-<count>.png`, or the same
/// ending in `.part`.
fn own_name(name: &str) -> bool {
    let name = name.strip_suffix(".part").unwrap_or(name);
    let Some(stem) = name.strip_suffix(".png") else {
        return false;
    };
    let Some((millis, count)) = stem.split_once('-') else {
        return false;
    };
    [millis, count]
        .iter()
        .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
}

/// Whether `path` is one of the app's own saved images directly inside `dir`: named as `save`
/// names them, and a file, not a link (M2.4). Nothing else may be deleted, so a path with
/// `..`, one in another folder, or a copied file never is.
fn own_file(dir: &Path, path: &Path) -> bool {
    let named = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(own_name);
    let inside = path.parent() == Some(dir);
    let plain = fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_file());
    named && inside && plain
}

/// Removes a saved image the page no longer needs (M2.4). One already gone is not an error;
/// any other path is refused.
pub fn remove(dir: &Path, path: &Path) -> Result<(), String> {
    if !path.exists() && fs::symlink_metadata(path).is_err() {
        return Ok(());
    }
    if !own_file(dir, path) {
        return Err("not-pasted".into());
    }
    fs::remove_file(path).map_err(|e| e.to_string())
}

/// Removes every saved image left in `dir`, at startup: the upload queue does not survive a
/// restart or a workspace switch, so none can be retried (M2.4). Anything else is left, and a
/// file that cannot be removed is tried again next time.
pub fn clear(dir: &Path) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| own_file(dir, path) && fs::remove_file(path).is_ok())
        .count()
}

/// Removes a saved image in the active workspace's `pasted` folder: after Cancel, an upload
/// that can no longer be retried, or an image no page took (M2.4).
#[tauri::command]
pub fn remove_pasted_image(
    data: tauri::State<'_, crate::db::AppData>,
    path: String,
) -> Result<(), String> {
    remove(&pasted_dir(&data.dir), Path::new(&path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageEncoder, Rgba, RgbaImage};

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "worship-q-pasted-image-{name}-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            Self(dir)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// A 3×2 image: one fully transparent pixel, one half transparent, the rest solid.
    fn sample() -> RgbaImage {
        let mut image = RgbaImage::from_pixel(3, 2, Rgba([200, 30, 40, 255]));
        image.put_pixel(0, 0, Rgba([0, 0, 0, 0]));
        image.put_pixel(1, 0, Rgba([10, 20, 30, 128]));
        image
    }

    fn encode(image: &RgbaImage, format: ImageFormat) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        image.write_to(&mut out, format).unwrap();
        out.into_inner()
    }

    /// A 32-bit bitmap with a BITMAPV5HEADER and an alpha mask, as Windows gives `CF_DIBV5`.
    fn dib_v5(image: &RgbaImage) -> Vec<u8> {
        let (width, height) = image.dimensions();
        let mut dib = Vec::new();
        let put = |dib: &mut Vec<u8>, value: u32| dib.extend_from_slice(&value.to_le_bytes());
        put(&mut dib, 124); // header size
        dib.extend_from_slice(&(width as i32).to_le_bytes());
        dib.extend_from_slice(&(height as i32).to_le_bytes()); // bottom-up
        dib.extend_from_slice(&1u16.to_le_bytes()); // planes
        dib.extend_from_slice(&32u16.to_le_bytes()); // bits a pixel
        put(&mut dib, 3); // BI_BITFIELDS
        put(&mut dib, width * height * 4);
        put(&mut dib, 2835);
        put(&mut dib, 2835);
        put(&mut dib, 0);
        put(&mut dib, 0);
        put(&mut dib, 0x00ff_0000); // red
        put(&mut dib, 0x0000_ff00); // green
        put(&mut dib, 0x0000_00ff); // blue
        put(&mut dib, 0xff00_0000); // alpha
        put(&mut dib, 0x7352_4742); // sRGB
        dib.extend_from_slice(&[0; 36]); // endpoints
        put(&mut dib, 0);
        put(&mut dib, 0);
        put(&mut dib, 0); // gamma
        put(&mut dib, 4); // intent
        put(&mut dib, 0);
        put(&mut dib, 0);
        put(&mut dib, 0); // reserved
        assert_eq!(dib.len(), 124);
        for y in (0..height).rev() {
            for x in 0..width {
                let Rgba([r, g, b, a]) = *image.get_pixel(x, y);
                dib.extend_from_slice(&[b, g, r, a]);
            }
        }
        dib
    }

    fn read_back(saved: &SavedImage) -> RgbaImage {
        image::open(&saved.path).unwrap().to_rgba8()
    }

    #[test]
    fn a_png_is_saved_with_its_transparency() {
        let folder = Folder::new("png");
        let saved = save(Encoded::Png(encode(&sample(), ImageFormat::Png)), &folder.0).unwrap();
        assert_eq!((saved.width, saved.height), (3, 2));
        assert!(saved.path.ends_with(".png"));
        assert_eq!(saved.bytes, fs::metadata(&saved.path).unwrap().len());
        assert_eq!(read_back(&saved), sample());
    }

    #[test]
    fn a_tiff_becomes_a_png_with_its_transparency() {
        let folder = Folder::new("tiff");
        let saved = save(
            Encoded::Tiff(encode(&sample(), ImageFormat::Tiff)),
            &folder.0,
        )
        .unwrap();
        assert_eq!(read_back(&saved), sample());
    }

    #[test]
    fn a_windows_bitmap_becomes_a_png_with_its_transparency() {
        let folder = Folder::new("dib");
        let saved = save(Encoded::Dib(dib_v5(&sample())), &folder.0).unwrap();
        assert_eq!(read_back(&saved), sample());
    }

    #[test]
    fn a_bitmap_with_a_plain_header_is_read_too() {
        // What `CF_DIB` gives: a 40-byte header, 24 bits a pixel, no transparency.
        let rgb = image::DynamicImage::ImageRgba8(sample()).to_rgb8();
        let mut bmp = Cursor::new(Vec::new());
        image::codecs::bmp::BmpEncoder::new(&mut bmp)
            .write_image(rgb.as_raw(), 3, 2, image::ExtendedColorType::Rgb8)
            .unwrap();
        let dib = bmp.into_inner()[14..].to_vec();
        let folder = Folder::new("dib24");
        let saved = save(Encoded::Dib(dib), &folder.0).unwrap();
        assert_eq!(read_back(&saved).get_pixel(2, 1), &Rgba([200, 30, 40, 255]));
    }

    #[test]
    fn two_pastes_never_share_a_name() {
        let folder = Folder::new("names");
        let png = encode(&sample(), ImageFormat::Png);
        let first = save(Encoded::Png(png.clone()), &folder.0).unwrap();
        let second = save(Encoded::Png(png), &folder.0).unwrap();
        assert_ne!(first.path, second.path);
    }

    #[test]
    fn a_damaged_image_is_unreadable_and_leaves_nothing() {
        let folder = Folder::new("damaged");
        let mut png = encode(&sample(), ImageFormat::Png);
        png.truncate(png.len() / 2);
        assert_eq!(
            save(Encoded::Png(png), &folder.0),
            Err(ImageError::Unreadable)
        );
        assert_eq!(
            save(Encoded::Tiff(b"not a tiff".to_vec()), &folder.0),
            Err(ImageError::Unreadable)
        );
        assert_eq!(
            save(Encoded::Dib(vec![0; 10]), &folder.0),
            Err(ImageError::Unreadable)
        );
        assert!(!folder.0.exists() || fs::read_dir(&folder.0).unwrap().next().is_none());
    }

    /// A PNG whose header claims `width`×`height`, with no pixels after it.
    fn png_header(width: u32, height: u32) -> Vec<u8> {
        let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
        let mut chunk = b"IHDR".to_vec();
        chunk.extend_from_slice(&width.to_be_bytes());
        chunk.extend_from_slice(&height.to_be_bytes());
        chunk.extend_from_slice(&[8, 6, 0, 0, 0]);
        png.extend_from_slice(&13u32.to_be_bytes());
        png.extend_from_slice(&chunk);
        png.extend_from_slice(&crc32(&chunk).to_be_bytes());
        // An empty compressed stream, then the end, so the header can be read.
        for (kind, data) in [
            (&b"IDAT"[..], &b"\x78\x9c\x03\x00\x00\x00\x00\x01"[..]),
            (b"IEND", b""),
        ] {
            let mut chunk = kind.to_vec();
            chunk.extend_from_slice(data);
            png.extend_from_slice(&(data.len() as u32).to_be_bytes());
            png.extend_from_slice(&chunk);
            png.extend_from_slice(&crc32(&chunk).to_be_bytes());
        }
        png
    }

    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xffff_ffffu32;
        for &byte in data {
            crc ^= u32::from(byte);
            for _ in 0..8 {
                crc = if crc & 1 != 0 {
                    (crc >> 1) ^ 0xedb8_8320
                } else {
                    crc >> 1
                };
            }
        }
        !crc
    }

    #[test]
    fn an_image_over_100_megapixels_is_refused_from_its_header() {
        // 10,001 × 10,000 would need about 400 MB to decode; nothing is allocated for it.
        let folder = Folder::new("huge");
        assert_eq!(
            save(Encoded::Png(png_header(10_001, 10_000)), &folder.0),
            Err(ImageError::TooLarge)
        );
        assert!(!folder.0.exists());
    }

    #[test]
    fn an_image_of_exactly_100_megapixels_is_not_refused_for_its_size() {
        // Its header passes; with no pixels after it, it is then unreadable.
        assert_eq!(
            decode(Encoded::Png(png_header(10_000, 10_000))).unwrap_err(),
            ImageError::Unreadable
        );
    }

    #[test]
    fn a_bitmap_over_the_limit_is_refused_from_its_header() {
        let mut dib = dib_v5(&sample());
        dib[4..8].copy_from_slice(&20_000i32.to_le_bytes());
        dib[8..12].copy_from_slice(&20_000i32.to_le_bytes());
        assert_eq!(decode(Encoded::Dib(dib)).unwrap_err(), ImageError::TooLarge);
    }

    #[test]
    fn too_many_encoded_bytes_are_refused_before_decoding() {
        assert_eq!(
            decode(Encoded::Png(vec![0; MAX_ENCODED + 1])).unwrap_err(),
            ImageError::TooLarge
        );
    }

    #[test]
    fn only_names_it_gives_are_its_own() {
        for name in [
            "1765200000000-0.png",
            "1-12.png",
            "1765200000000-3.png.part",
        ] {
            assert!(own_name(name), "{name}");
        }
        for name in [
            "photo.png",
            "1-0.jpg",
            "-0.png",
            "1-.png",
            "1-0.png.bak",
            "1-0-0.png",
            "a1-0.png",
        ] {
            assert!(!own_name(name), "{name}");
        }
    }

    #[test]
    fn removes_only_its_own_files_inside_the_folder() {
        let root = Folder::new("remove");
        let dir = root.0.join(PASTED_DIR);
        fs::create_dir_all(&dir).unwrap();
        let own = dir.join("1-0.png");
        fs::write(&own, b"x").unwrap();
        let copied = dir.join("photo.png");
        fs::write(&copied, b"x").unwrap();
        let outside = root.0.join("2-0.png");
        fs::write(&outside, b"x").unwrap();
        let sideways = dir.join("..").join("2-0.png");

        assert_eq!(remove(&dir, &copied), Err("not-pasted".into()));
        assert_eq!(remove(&dir, &outside), Err("not-pasted".into()));
        assert_eq!(remove(&dir, &sideways), Err("not-pasted".into()));
        assert!(copied.exists() && outside.exists());
        assert_eq!(remove(&dir, &own), Ok(()));
        assert!(!own.exists());
        // Already gone.
        assert_eq!(remove(&dir, &own), Ok(()));
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_or_removes_a_link() {
        let root = Folder::new("link");
        let dir = root.0.join(PASTED_DIR);
        fs::create_dir_all(&dir).unwrap();
        let target = root.0.join("kept.png");
        fs::write(&target, b"x").unwrap();
        let link = dir.join("1-0.png");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert_eq!(remove(&dir, &link), Err("not-pasted".into()));
        assert_eq!(clear(&dir), 0);
        assert!(target.exists() && fs::symlink_metadata(&link).is_ok());
    }

    #[test]
    fn startup_clears_its_own_files_and_nothing_else() {
        let root = Folder::new("clear");
        let dir = root.0.join(PASTED_DIR);
        fs::create_dir_all(dir.join("9-9.png")).unwrap();
        for name in ["1-0.png", "2-1.png.part", "notes.txt"] {
            fs::write(dir.join(name), b"x").unwrap();
        }
        assert_eq!(clear(&dir), 2);
        let mut left: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["9-9.png", "notes.txt"]);
        assert_eq!(clear(&root.0.join("missing")), 0);
    }

    #[test]
    fn a_folder_that_cannot_be_written_leaves_no_partial_file() {
        let folder = Folder::new("blocked");
        fs::create_dir_all(&folder.0).unwrap();
        // A file where the folder should be.
        let blocked = folder.0.join("pasted");
        fs::write(&blocked, b"x").unwrap();
        let result = save(Encoded::Png(encode(&sample(), ImageFormat::Png)), &blocked);
        assert!(matches!(result, Err(ImageError::Failed(_))));
        let left: Vec<_> = fs::read_dir(&folder.0).unwrap().collect();
        assert_eq!(left.len(), 1);
    }
}
