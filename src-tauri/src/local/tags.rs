//! Tag-Lesen über `lofty` (MIT OR Apache-2.0). Gelesen werden nur Tags, Audio-Eigenschaften (Dauer)
//! und – auf Wunsch – das erste eingebettete Bild; die Audiodaten selbst werden nie geladen.
//! Das ist der Grund für die Wahl von Rust: bei zehntausenden Dateien (ca. 80 GB) würde JS jede
//! Datei als Blob in den Speicher holen.

use std::path::Path;

use lofty::config::{ParseOptions, ParsingMode};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag};

/// Album-Künstler für Sampler (Compilation-Flag gesetzt, kein eigener Album-Künstler).
pub const VARIOUS_ARTISTS: &str = "Various Artists";

/// Eingebettetes Bild (Rohbytes; Format wird beim Ablegen über Magic Bytes bestimmt).
pub struct EmbeddedCover(pub Vec<u8>);

#[derive(Default)]
pub struct ParsedTags {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub year: Option<u32>,
    pub isrc: Option<String>,
    /// Aufgerundete Dauer in Sekunden (> 0).
    pub duration_sec: u32,
    pub cover: Option<EmbeddedCover>,
}

#[derive(Debug)]
pub enum TagError {
    /// Datei nicht lesbar oder kein erkennbares Audioformat.
    Unreadable(String),
    /// Container gelesen, aber keine Dauer ermittelbar (leere oder defekte Datei).
    NoDuration,
}

impl std::fmt::Display for TagError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TagError::Unreadable(reason) => write!(f, "unreadable: {reason}"),
            TagError::NoDuration => write!(f, "no duration"),
        }
    }
}

fn clean(value: Option<impl AsRef<str>>) -> Option<String> {
    let trimmed = value?.as_ref().trim().to_string();
    (!trimmed.is_empty()).then_some(trimmed)
}

/// ISRC-Format `CCXXXYYNNNNN` (Länderkennung, Registrant, Jahr, Nummer), normalisiert; sonst `None`.
pub fn normalize_isrc(raw: &str) -> Option<String> {
    let isrc: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .flat_map(char::to_uppercase)
        .collect();
    let bytes = isrc.as_bytes();
    let valid = bytes.len() == 12
        && bytes[0..2].iter().all(u8::is_ascii_uppercase)
        && bytes[2..5].iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        && bytes[5..12].iter().all(u8::is_ascii_digit);
    valid.then_some(isrc)
}

fn read_year(tag: &Tag) -> Option<u32> {
    let year = u32::from(tag.date()?.year);
    (1000..=9999).contains(&year).then_some(year)
}

/// Liest Tags und Dauer. `with_cover = false` überspringt Bilddaten (schneller; für Titel eines
/// Albums, dessen Cover schon bekannt ist).
pub fn read_tags(path: &Path, with_cover: bool) -> Result<ParsedTags, TagError> {
    let options = ParseOptions::new()
        .parsing_mode(ParsingMode::BestAttempt)
        .read_cover_art(with_cover);
    let tagged = Probe::open(path)
        .map_err(|e| TagError::Unreadable(e.to_string()))?
        .options(options)
        .guess_file_type()
        .map_err(|e| TagError::Unreadable(e.to_string()))?
        .read()
        .map_err(|e| TagError::Unreadable(e.to_string()))?;

    let duration = tagged.properties().duration();
    if duration.is_zero() {
        return Err(TagError::NoDuration);
    }
    let duration_sec = u32::try_from(duration.as_secs() + u64::from(duration.subsec_nanos() > 0))
        .unwrap_or(u32::MAX);

    let mut parsed = ParsedTags {
        duration_sec,
        ..ParsedTags::default()
    };
    if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
        parsed.title = clean(tag.title());
        parsed.artist = clean(tag.artist());
        parsed.album = clean(tag.album());
        // Sampler ohne Album-Künstler-Tag: als "Various Artists" führen, sonst zerfällt das Album je Titel.
        let compilation = tag
            .get_string(ItemKey::FlagCompilation)
            .is_some_and(|v| matches!(v.trim(), "1" | "true"));
        parsed.album_artist = clean(tag.get_string(ItemKey::AlbumArtist))
            .or_else(|| compilation.then(|| VARIOUS_ARTISTS.to_string()));
        parsed.track_number = tag.track().filter(|n| *n > 0);
        parsed.disc_number = tag.disk().filter(|n| *n > 0);
        parsed.year = read_year(tag);
        parsed.isrc = tag.get_string(ItemKey::Isrc).and_then(normalize_isrc);
        if with_cover {
            parsed.cover = tag
                .pictures()
                .iter()
                .find(|p| !p.data().is_empty())
                .map(|p| EmbeddedCover(p.data().to_vec()));
        }
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::testutil::{FIXTURE_FORMATS, TagSpec, tagged_fixture};

    #[test]
    fn isrc_is_validated_and_normalized() {
        assert_eq!(normalize_isrc("us-abc-12-34567"), Some("USABC1234567".into()));
        assert_eq!(normalize_isrc(" GBAYE0601498 "), Some("GBAYE0601498".into()));
        assert_eq!(normalize_isrc("nonsense"), None);
        assert_eq!(normalize_isrc("USABC123456"), None);
    }

    #[test]
    fn reads_tags_duration_and_cover_for_every_format() {
        for format in FIXTURE_FORMATS {
            let dir = tempfile::tempdir().unwrap();
            let path = tagged_fixture(dir.path(), format, &TagSpec::full());
            let tags = read_tags(&path, true).unwrap_or_else(|e| panic!("{format}: {e}"));
            assert_eq!(tags.title.as_deref(), Some("Testtitel"), "{format}");
            assert_eq!(tags.artist.as_deref(), Some("Testkünstler"), "{format}");
            assert_eq!(tags.album.as_deref(), Some("Testalbum"), "{format}");
            assert_eq!(tags.track_number, Some(3), "{format}");
            assert!(tags.duration_sec >= 1, "{format}: duration {}", tags.duration_sec);
            assert!(tags.cover.is_some(), "{format}: cover");
        }
    }

    #[test]
    fn extended_fields_survive_in_formats_that_support_them() {
        for format in ["mp3", "flac", "m4a", "opus"] {
            let dir = tempfile::tempdir().unwrap();
            let path = tagged_fixture(dir.path(), format, &TagSpec::full());
            let tags = read_tags(&path, false).unwrap();
            assert_eq!(tags.album_artist.as_deref(), Some("Testalbumkünstler"), "{format}");
            assert_eq!(tags.disc_number, Some(2), "{format}");
            assert_eq!(tags.year, Some(1999), "{format}");
            assert_eq!(tags.isrc.as_deref(), Some("USABC1234567"), "{format}");
        }
    }

    #[test]
    fn compilation_without_album_artist_is_various_artists() {
        for format in FIXTURE_FORMATS {
            let dir = tempfile::tempdir().unwrap();
            let spec = TagSpec {
                album_artist: None,
                compilation: true,
                ..TagSpec::basic("Lied", "Jemand", "Sampler")
            };
            let path = tagged_fixture(dir.path(), format, &spec);
            let tags = read_tags(&path, false).unwrap();
            assert_eq!(tags.album_artist.as_deref(), Some(VARIOUS_ARTISTS), "{format}");
        }
    }

    #[test]
    fn explicit_album_artist_wins_over_compilation_flag() {
        let dir = tempfile::tempdir().unwrap();
        let spec = TagSpec { compilation: true, ..TagSpec::full() };
        let path = tagged_fixture(dir.path(), "mp3", &spec);
        let tags = read_tags(&path, false).unwrap();
        assert_eq!(tags.album_artist.as_deref(), Some("Testalbumkünstler"));
    }

    #[test]
    fn cover_is_skipped_when_not_requested() {
        let dir = tempfile::tempdir().unwrap();
        let path = tagged_fixture(dir.path(), "mp3", &TagSpec::full());
        assert!(read_tags(&path, false).unwrap().cover.is_none());
        assert!(read_tags(&path, true).unwrap().cover.is_some());
    }

    #[test]
    fn untagged_file_has_only_a_duration() {
        let dir = tempfile::tempdir().unwrap();
        let path = tagged_fixture(dir.path(), "wav", &TagSpec::none());
        let tags = read_tags(&path, true).unwrap();
        assert!(tags.title.is_none() && tags.artist.is_none() && tags.album.is_none());
        assert!(tags.duration_sec >= 1);
    }

    #[test]
    fn unreadable_and_empty_files_are_errors() {
        let dir = tempfile::tempdir().unwrap();
        let garbage = dir.path().join("kaputt.mp3");
        std::fs::write(&garbage, b"das ist keine audiodatei, nur text").unwrap();
        assert!(read_tags(&garbage, true).is_err());
        let empty = dir.path().join("leer.flac");
        std::fs::write(&empty, b"").unwrap();
        assert!(read_tags(&empty, true).is_err());
        assert!(read_tags(&dir.path().join("fehlt.mp3"), true).is_err());
    }
}
