//! Hilfen für die Rust-Tests: kopiert eine untaggte Fixture (`tests/fixtures/sample.<format>`) und
//! schreibt die gewünschten Tags mit lofty hinein.

use std::fs;
use std::path::{Path, PathBuf};

use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFile, TaggedFileExt};
use lofty::picture::{Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::items::Timestamp;
use lofty::tag::{Accessor, ItemKey, Tag, TagType};

/// Je ein Fixture pro unterstütztem Format (Endung = Dateiendung der Fixture).
pub const FIXTURE_FORMATS: [&str; 8] = ["mp3", "m4a", "aac", "flac", "wav", "aiff", "ogg", "opus"];

/// Kleines, gültiges PNG-Magic mit Füllbytes (der Cache prüft nur die Magic Bytes).
pub const COVER_PNG: &[u8] = &[
    0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, b'I', b'H', b'D', b'R', 0, 0, 0, 1, 0, 0, 0, 1, 8, 0,
    0, 0, 0,
];

#[derive(Default, Clone)]
pub struct TagSpec {
    pub title: Option<&'static str>,
    pub artist: Option<&'static str>,
    pub album: Option<&'static str>,
    pub album_artist: Option<&'static str>,
    pub track: Option<u32>,
    pub disc: Option<u32>,
    pub year: Option<u32>,
    pub isrc: Option<&'static str>,
    pub compilation: bool,
    pub cover: Option<&'static [u8]>,
}

impl TagSpec {
    pub fn none() -> Self {
        Self::default()
    }

    pub fn full() -> Self {
        Self {
            title: Some("Testtitel"),
            artist: Some("Testkünstler"),
            album: Some("Testalbum"),
            album_artist: Some("Testalbumkünstler"),
            track: Some(3),
            disc: Some(2),
            year: Some(1999),
            isrc: Some("USABC1234567"),
            compilation: false,
            cover: Some(COVER_PNG),
        }
    }

    pub fn basic(title: &'static str, artist: &'static str, album: &'static str) -> Self {
        Self {
            title: Some(title),
            artist: Some(artist),
            album: Some(album),
            ..Self::default()
        }
    }

    pub fn with_cover(mut self, cover: &'static [u8]) -> Self {
        self.cover = Some(cover);
        self
    }

    fn is_empty(&self) -> bool {
        self.title.is_none()
            && self.artist.is_none()
            && self.album.is_none()
            && self.album_artist.is_none()
            && self.track.is_none()
            && self.disc.is_none()
            && self.year.is_none()
            && self.isrc.is_none()
            && !self.compilation
            && self.cover.is_none()
    }
}

pub fn fixture_path(format: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("fixtures")
        .join(format!("sample.{format}"))
}

/// Kopie der Fixture als `<dir>/fixture.<format>` mit den Tags aus `spec`.
pub fn tagged_fixture(dir: &Path, format: &str, spec: &TagSpec) -> PathBuf {
    tagged_fixture_named(dir, &format!("fixture.{format}"), format, spec)
}

/// Wie `tagged_fixture`, aber mit frei wählbarem Dateinamen (auch in Unterordnern, die angelegt werden).
pub fn tagged_fixture_named(dir: &Path, file_name: &str, format: &str, spec: &TagSpec) -> PathBuf {
    let dest = dir.join(file_name);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::copy(fixture_path(format), &dest).unwrap();
    if spec.is_empty() {
        return dest;
    }
    let mut tagged: TaggedFile = Probe::open(&dest).unwrap().read().unwrap();
    // WAV/AIFF kennen sonst nur Text-Chunks ohne Bilder/ISRC; ID3v2 deckt alles ab.
    let tag_type = match format {
        "wav" | "aiff" => TagType::Id3v2,
        _ => tagged.primary_tag_type(),
    };
    if tagged.tag(tag_type).is_none() {
        tagged.insert_tag(Tag::new(tag_type));
    }
    let tag = tagged.tag_mut(tag_type).unwrap();
    if let Some(v) = spec.title {
        tag.set_title(v.to_string());
    }
    if let Some(v) = spec.artist {
        tag.set_artist(v.to_string());
    }
    if let Some(v) = spec.album {
        tag.set_album(v.to_string());
    }
    if let Some(v) = spec.album_artist {
        tag.insert_text(ItemKey::AlbumArtist, v.to_string());
    }
    if spec.compilation {
        tag.insert_text(ItemKey::FlagCompilation, "1".to_string());
    }
    if let Some(v) = spec.track {
        tag.set_track(v);
    }
    if let Some(v) = spec.disc {
        tag.set_disk(v);
    }
    if let Some(v) = spec.year {
        tag.set_date(Timestamp {
            year: u16::try_from(v).unwrap(),
            ..Timestamp::default()
        });
    }
    if let Some(v) = spec.isrc {
        tag.insert_text(ItemKey::Isrc, v.to_string());
    }
    if let Some(data) = spec.cover {
        tag.push_picture(
            Picture::unchecked(data.to_vec())
                .pic_type(PictureType::CoverFront)
                .build(),
        );
    }
    tagged
        .save_to_path(&dest, WriteOptions::default())
        .unwrap_or_else(|e| panic!("{format}: Tags schreiben fehlgeschlagen: {e}"));
    dest
}
