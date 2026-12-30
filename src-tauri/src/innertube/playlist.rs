use serde::Serialize;
use serde_json::{json, Value};

use super::client::post_with_retry;
use super::page::{next_continuation_data, parse_track_page, TrackPage};
use super::parse::{extract_best_thumbnail, runs_text, split_parts, walk};

const SHELF: &str = "musicPlaylistShelf";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistInfo {
    pub playlist_id: String,
    pub title: String,
    pub description: String,
    pub thumbnail: String,
    /// Length of the whole playlist according to its header.
    pub track_count: Option<usize>,
    /// The first page.
    #[serde(flatten)]
    pub page: TrackPage,
}

fn playlist_header(response: &Value) -> Option<&Value> {
    for key in [
        "musicResponsiveHeaderRenderer",
        "musicDetailHeaderRenderer",
        "musicEditablePlaylistDetailHeaderRenderer",
        "musicImmersiveHeaderRenderer",
    ] {
        let mut headers = Vec::new();
        walk(response, key, &mut headers);
        if let Some(header) = headers.into_iter().next() {
            return Some(header);
        }
    }
    None
}

struct Header {
    title: String,
    description: String,
    thumbnail: String,
    track_count: Option<usize>,
}

/// Reads `1,234 songs` out of a line such as `1.4M views • 1,234 songs • 80+ hours`.
fn parse_track_count(line: &str) -> Option<usize> {
    split_parts(line).find_map(|part| {
        let (count, unit) = part.rsplit_once(' ')?;
        matches!(unit, "song" | "songs" | "track" | "tracks")
            .then(|| count.replace(',', "").parse().ok())?
    })
}

fn parse_header(response: &Value) -> Header {
    let header = playlist_header(response).unwrap_or(&Value::Null);
    let text = |key: &str| header.get(key).map(runs_text).filter(|text| !text.trim().is_empty());
    Header {
        title: text("title").unwrap_or_else(|| "YouTube Music Playlist".to_string()),
        description: text("description")
            .or_else(|| header.pointer("/description/musicDescriptionShelfRenderer/description").map(runs_text))
            .unwrap_or_default(),
        thumbnail: extract_best_thumbnail(header),
        track_count: text("secondSubtitle").and_then(|line| parse_track_count(&line)),
    }
}

/// Token announced next to the shelf instead of inside it. For a complete playlist it leads to
/// suggested songs, so it only counts when songs are missing.
fn outer_continuation(response: &Value) -> Option<String> {
    let mut lists = Vec::new();
    walk(response, "sectionListRenderer", &mut lists);
    lists.into_iter().find_map(next_continuation_data).or_else(|| next_continuation_data(response))
}

fn parse_playlist(playlist_id: &str, response: &Value) -> PlaylistInfo {
    let header = parse_header(response);
    let mut page = parse_track_page(response, SHELF);
    let is_incomplete = header.track_count.is_some_and(|count| count > page.tracks.len() + page.skipped);
    if page.continuation.is_none() && is_incomplete {
        page.continuation = outer_continuation(response);
    }
    PlaylistInfo {
        playlist_id: playlist_id.to_string(),
        title: header.title,
        description: header.description,
        thumbnail: header.thumbnail,
        track_count: header.track_count,
        page,
    }
}

/// Details of a playlist and its first page of songs, `playlist_page` reads the others.
pub async fn playlist(playlist_id: &str) -> Result<PlaylistInfo, String> {
    let id = playlist_id.trim();
    if id.len() < 10 || id.len() > 100
        || !id.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
    {
        return Err("Enter a valid public YouTube Music playlist link.".into());
    }

    let browse_id = if id.starts_with("VL") { id.to_string() } else { format!("VL{id}") };
    let response = post_with_retry("browse", json!({ "browseId": browse_id })).await?;
    let playlist = parse_playlist(id, &response);
    if playlist.page.tracks.is_empty() && playlist.page.continuation.is_none() {
        return Err("No public tracks were found in that YouTube Music playlist. It may be private or unavailable.".into());
    }
    Ok(playlist)
}

pub async fn playlist_page(continuation: &str) -> Result<TrackPage, String> {
    let response = post_with_retry("browse", json!({ "continuation": continuation })).await?;
    Ok(parse_track_page(&response, SHELF))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(index: usize) -> Value {
        json!({"musicResponsiveListItemRenderer": {
            "flexColumns": [
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": format!("Track {index}")}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [
                    {"text": "Artist One", "navigationEndpoint": {"browseEndpoint": {"browseId": "UC1"}}}
                ]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [
                    {"text": "Album One", "navigationEndpoint": {"browseEndpoint": {"browseId": "MPREb_1"}}}
                ]}}}
            ],
            "fixedColumns": [{"musicResponsiveListItemFixedColumnRenderer": {"text": {"runs": [{"text": "3:25"}]}}}],
            "playlistItemData": {"videoId": format!("video-{index}")}
        }})
    }

    fn next_page(token: &str) -> Value {
        json!({"continuationItemRenderer": {"continuationEndpoint": {"continuationCommand": {
            "token": token, "request": "CONTINUATION_REQUEST_TYPE_BROWSE"
        }}}})
    }

    fn rows(range: std::ops::Range<usize>, token: Option<&str>) -> Vec<Value> {
        range.map(row).chain(token.map(next_page)).collect()
    }

    fn first_page(contents: Vec<Value>, count: &str) -> Value {
        json!({"contents": {"twoColumnBrowseResultsRenderer": {
            "tabs": [{"tabRenderer": {"content": {"sectionListRenderer": {"contents": [{
                "musicResponsiveHeaderRenderer": {
                    "title": {"runs": [{"text": "Road Trip"}]},
                    "description": {"musicDescriptionShelfRenderer": {"description": {"runs": [{"text": "Songs for the drive"}]}}},
                    "secondSubtitle": {"runs": [{"text": "1.4M views"}, {"text": " • "}, {"text": count}, {"text": " • "}, {"text": "16+ hours"}]},
                    "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                        {"url": "https://example.com/cover.jpg", "width": 544}
                    ]}}}
                }
            }]}}}}],
            "secondaryContents": {"sectionListRenderer": {
                "contents": [{"musicPlaylistShelfRenderer": {"contents": contents}}],
                "continuations": [{"nextContinuationData": {"continuation": "suggestions"}}]
            }}
        }}})
    }

    fn appended_page(items: Vec<Value>) -> Value {
        json!({"onResponseReceivedActions": [{"appendContinuationItemsAction": {
            "continuationItems": items, "targetId": "shelf"
        }}]})
    }

    #[test]
    fn follows_appended_pages_past_the_first_hundred_songs() {
        let pages = [
            ("page-2", appended_page(rows(100..200, Some("page-3")))),
            ("page-3", appended_page(rows(200..250, None))),
        ];
        let playlist = parse_playlist("PL1234567890", &first_page(rows(0..100, Some("page-2")), "250 songs"));
        assert_eq!(playlist.track_count, Some(250));

        let mut ids: Vec<String> = playlist.page.tracks.iter().map(|track| track.video_id.clone()).collect();
        assert_eq!(ids.len(), 100);
        let mut token = playlist.page.continuation;
        while let Some(current) = token {
            let (_, response) = pages.iter().find(|(name, _)| *name == current).unwrap();
            let page = parse_track_page(response, SHELF);
            ids.extend(page.tracks.into_iter().map(|track| track.video_id));
            token = page.continuation;
        }
        assert_eq!(ids, (0..250).map(|index| format!("video-{index}")).collect::<Vec<_>>());
    }

    #[test]
    fn reads_playlist_header_and_track_columns() {
        let playlist = parse_playlist("PL1234567890", &first_page(rows(0..1, None), "1 song"));
        assert_eq!(playlist.title, "Road Trip");
        assert_eq!(playlist.description, "Songs for the drive");
        assert_eq!(playlist.thumbnail, "https://example.com/cover.jpg");
        assert_eq!(playlist.page.continuation, None);
        let track = &playlist.page.tracks[0];
        assert_eq!(track.title, "Track 0");
        assert_eq!(track.artist, "Artist One");
        assert_eq!(track.album, "Album One");
        assert_eq!(track.duration, "3:25");
    }

    #[test]
    fn uses_the_outer_token_only_when_songs_are_missing() {
        let complete = parse_playlist("PL1234567890", &first_page(rows(0..2, None), "2 songs"));
        assert_eq!(complete.page.continuation, None);
        let incomplete = parse_playlist("PL1234567890", &first_page(rows(0..2, None), "1,200 songs"));
        assert_eq!(incomplete.track_count, Some(1200));
        assert_eq!(incomplete.page.continuation.as_deref(), Some("suggestions"));
    }

    #[test]
    fn reads_older_continuation_pages() {
        let response = json!({"continuationContents": {"musicPlaylistShelfContinuation": {
            "contents": [row(1)],
            "continuations": [{"nextContinuationData": {"continuation": "next"}}]
        }}});
        let page = parse_track_page(&response, SHELF);
        assert_eq!(page.tracks[0].video_id, "video-1");
        assert_eq!(page.continuation.as_deref(), Some("next"));
    }

    #[test]
    fn reads_older_headers() {
        let header = parse_header(&json!({"header": {"musicDetailHeaderRenderer": {
            "title": {"runs": [{"text": "Road Trip"}]},
            "description": {"runs": [{"text": "Songs for the drive"}]},
            "secondSubtitle": {"runs": [{"text": "12 tracks"}]}
        }}}));
        assert_eq!((header.title.as_str(), header.description.as_str()), ("Road Trip", "Songs for the drive"));
        assert_eq!(header.track_count, Some(12));
    }

    #[test]
    fn keeps_greyed_out_songs_and_counts_deleted_ones() {
        let mut greyed_out = row(1);
        greyed_out["musicResponsiveListItemRenderer"]["musicItemRendererDisplayPolicy"] =
            json!("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT");
        let mut deleted = row(2);
        deleted["musicResponsiveListItemRenderer"].as_object_mut().unwrap().remove("playlistItemData");
        let page = parse_track_page(&appended_page(vec![row(0), greyed_out, deleted]), SHELF);
        assert_eq!(page.tracks.iter().map(|track| track.is_unavailable).collect::<Vec<_>>(), [false, true]);
        assert_eq!(page.skipped, 1);
    }
}
