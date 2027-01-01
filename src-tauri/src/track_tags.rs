//! Reads the tags of an audio file without its audio, so that a scan only touches a small part
//! of every file. What the tags mean for the library is decided by
//! `src/lib/library/scan-actions/scanner/steps/parse-track-metadata.ts`, the same as in browsers.

use std::io::BufReader;

use lofty::config::ParseOptions;
use lofty::file::{AudioFile, FileType, TaggedFile, TaggedFileExt};
use lofty::picture::PictureType;
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag};
use serde::{Deserialize, Serialize};

#[derive(Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TrackTags {
    pub title: Option<String>,
    pub album: Option<String>,
    pub artists: Vec<String>,
    pub genre: Vec<String>,
    pub year: Option<String>,
    pub track_no: Option<u32>,
    pub track_of: Option<u32>,
    pub disc_no: Option<u32>,
    pub disc_of: Option<u32>,
    pub language: Option<String>,
    pub isrc: Option<String>,
    pub duration: f64,
    pub codec: String,
    /// Type of the picture that follows the header, if there is one.
    pub picture_type: Option<String>,
}

fn codec_name(file_type: FileType) -> &'static str {
    match file_type {
        FileType::Aac => "AAC",
        FileType::Flac => "FLAC",
        FileType::Mp4 => "MPEG-4/AAC",
        FileType::Mpeg => "MPEG 1 Layer 3",
        FileType::Opus => "Opus",
        FileType::Vorbis => "Vorbis I",
        FileType::Wav => "PCM",
        _ => "",
    }
}

fn strings(tag: &Tag, key: ItemKey) -> Vec<String> {
    tag.get_strings(key)
        // Version 2.4 of ID3 separates several values with zeros.
        .flat_map(|value| value.split('\0'))
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(String::from)
        .collect()
}

/// The year at the start of a date such as `1997-06-16`.
fn year(tag: &Tag) -> Option<String> {
    [ItemKey::RecordingDate, ItemKey::Year, ItemKey::ReleaseDate, ItemKey::OriginalReleaseDate]
        .into_iter()
        .filter_map(|key| tag.get_string(key))
        .find_map(|date| {
            let year = date.trim().get(..4)?;
            year.bytes().all(|byte| byte.is_ascii_digit()).then(|| year.to_string())
        })
}

fn read_tag(tag: &Tag, tags: &mut TrackTags) {
    let artists = strings(tag, ItemKey::TrackArtists);
    tags.title = strings(tag, ItemKey::TrackTitle).into_iter().next();
    tags.album = strings(tag, ItemKey::AlbumTitle).into_iter().next();
    tags.artists = if artists.is_empty() { strings(tag, ItemKey::TrackArtist) } else { artists };
    tags.genre = strings(tag, ItemKey::Genre);
    tags.year = year(tag);
    tags.track_no = tag.track();
    tags.track_of = tag.track_total();
    tags.disc_no = tag.disk();
    tags.disc_of = tag.disk_total();
    tags.language = strings(tag, ItemKey::Language).into_iter().next();
    tags.isrc = strings(tag, ItemKey::Isrc).into_iter().next();
}

fn take_picture(file: &TaggedFile) -> Option<(String, Vec<u8>)> {
    let pictures = || file.tags().iter().flat_map(Tag::pictures);
    let picture = pictures()
        .find(|picture| picture.pic_type() == PictureType::CoverFront)
        .or_else(|| pictures().next())?;
    let mime_type = picture.mime_type().map_or("image/jpeg", |mime_type| mime_type.as_str());

    Some((mime_type.to_string(), picture.data().to_vec()))
}

/// Returns the tags and the embedded cover, which is empty when there is none.
pub fn read(file: std::fs::File) -> Result<(TrackTags, Vec<u8>), String> {
    let file = Probe::new(BufReader::new(file))
        .options(ParseOptions::new())
        .guess_file_type()
        .map_err(|error| error.to_string())?
        .read()
        .map_err(|error| error.to_string())?;

    let mut tags = TrackTags {
        duration: file.properties().duration().as_secs_f64(),
        codec: codec_name(file.file_type()).to_string(),
        ..Default::default()
    };
    if let Some(tag) = file.primary_tag().or_else(|| file.first_tag()) {
        read_tag(tag, &mut tags);
    }

    let Some((picture_type, picture)) = take_picture(&file) else {
        return Ok((tags, Vec::new()));
    };
    tags.picture_type = Some(picture_type);

    Ok((tags, picture))
}

#[cfg(test)]
mod tests {
    use super::*;
    use lofty::config::WriteOptions;
    use lofty::picture::{MimeType, Picture};
    use lofty::tag::{TagExt, TagType};
    use std::path::PathBuf;

    /// One second of silence as 8 kHz, 16 bit mono.
    fn write_wav(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("adi-music-tags-{}-{name}.wav", std::process::id()));
        let data_length = 16_000_u32;
        let mut wav = Vec::new();
        wav.extend(b"RIFF");
        wav.extend((36 + data_length).to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16_u32.to_le_bytes());
        wav.extend(1_u16.to_le_bytes());
        wav.extend(1_u16.to_le_bytes());
        wav.extend(8_000_u32.to_le_bytes());
        wav.extend(16_000_u32.to_le_bytes());
        wav.extend(2_u16.to_le_bytes());
        wav.extend(16_u16.to_le_bytes());
        wav.extend(b"data");
        wav.extend(data_length.to_le_bytes());
        wav.resize(wav.len() + data_length as usize, 0);
        std::fs::write(&path, wav).unwrap();
        path
    }

    fn read_path(path: &PathBuf) -> (TrackTags, Vec<u8>) {
        read(std::fs::File::open(path).unwrap()).unwrap()
    }

    #[test]
    fn reads_the_tags_and_the_front_cover() {
        let path = write_wav("tagged");
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::TrackTitle, " Karma Police ".into());
        tag.insert_text(ItemKey::AlbumTitle, "OK Computer".into());
        tag.insert_text(ItemKey::TrackArtist, "Radiohead\0Guest".into());
        tag.insert_text(ItemKey::RecordingDate, "1997-06-16".into());
        tag.set_track(6);
        tag.set_track_total(12);
        let picture = |kind, data: &[u8]| {
            Picture::unchecked(data.to_vec()).pic_type(kind).mime_type(MimeType::Png).build()
        };
        tag.push_picture(picture(PictureType::CoverBack, b"back"));
        tag.push_picture(picture(PictureType::CoverFront, b"front"));
        tag.save_to_path(&path, WriteOptions::default()).unwrap();

        let (tags, cover) = read_path(&path);
        std::fs::remove_file(&path).unwrap();

        assert_eq!(tags.title.as_deref(), Some("Karma Police"));
        assert_eq!(tags.album.as_deref(), Some("OK Computer"));
        assert_eq!(tags.artists, ["Radiohead", "Guest"]);
        assert_eq!(tags.year.as_deref(), Some("1997"));
        assert_eq!((tags.track_no, tags.track_of), (Some(6), Some(12)));
        assert_eq!(tags.picture_type.as_deref(), Some("image/png"));
        assert_eq!(cover, b"front");
        assert_eq!(tags.codec, "PCM");
        assert!((tags.duration - 1.0).abs() < 0.01);
    }

    #[test]
    fn reads_files_without_tags() {
        let path = write_wav("untagged");
        let (tags, cover) = read_path(&path);
        std::fs::remove_file(&path).unwrap();

        assert!(tags.title.is_none() && tags.artists.is_empty() && cover.is_empty());
        assert!((tags.duration - 1.0).abs() < 0.01);
    }

    #[test]
    fn rejects_files_that_are_not_audio() {
        let path = std::env::temp_dir().join(format!("adi-music-tags-{}.txt", std::process::id()));
        std::fs::write(&path, "not audio").unwrap();
        let result = read(std::fs::File::open(&path).unwrap());
        std::fs::remove_file(&path).unwrap();

        assert!(result.is_err());
    }
}
