use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;

use super::client::{post, post_with_retry};
use super::page::{parse_track_page, read_page, validate_browse_id};
use super::parse::{
    extract_best_thumbnail, extract_wide_thumbnail, is_year_part, parse_item, parse_search_entities,
    runs_text, split_parts, walk, MusicItem, SearchEntity, UNKNOWN_ARTIST,
};

const MAX_BANNER_WIDTH: u64 = 1920;
const VERIFIED_ICONS: [&str; 3] = ["OFFICIAL_ARTIST_BADGE", "CHECK_CIRCLE_THICK", "VERIFIED"];

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseKind {
    Album,
    Single,
    Ep,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub id: String,
    pub title: String,
    pub kind: ReleaseKind,
    pub year: Option<String>,
    pub thumbnail: String,
}

/// The first releases of an artist, with a link to all of them if there are more.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseShelf {
    pub items: Vec<Release>,
    pub more: Option<BrowseTarget>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowseTarget {
    pub browse_id: String,
    pub params: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistPage {
    pub id: String,
    pub name: String,
    pub description: String,
    pub banner: String,
    pub thumbnail: String,
    /// As displayed, for example `12.3M`.
    pub subscribers: Option<String>,
    pub monthly_listeners: Option<String>,
    pub is_verified: bool,
    pub songs: Vec<MusicItem>,
    /// Playlist with all popular songs.
    pub songs_playlist_id: Option<String>,
    pub albums: ReleaseShelf,
    pub singles: ReleaseShelf,
    pub related: Vec<SearchEntity>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumArtist {
    pub name: String,
    pub id: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumPage {
    pub id: String,
    pub title: String,
    pub kind: ReleaseKind,
    pub artists: Vec<AlbumArtist>,
    pub year: Option<String>,
    pub description: String,
    pub thumbnail: String,
    pub tracks: Vec<MusicItem>,
}

fn find_header<'a>(response: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    keys.iter().find_map(|key| {
        let mut headers = Vec::new();
        walk(response, key, &mut headers);
        headers.into_iter().next()
    })
}

fn text_at(value: &Value, pointer: &str) -> Option<String> {
    value.pointer(pointer).map(runs_text).map(|text| text.trim().to_string()).filter(|text| !text.is_empty())
}

fn parse_kind(line: &str) -> Option<ReleaseKind> {
    split_parts(line).find_map(|part| match part {
        "Album" => Some(ReleaseKind::Album),
        "Single" => Some(ReleaseKind::Single),
        "EP" => Some(ReleaseKind::Ep),
        _ => None,
    })
}

fn parse_year(line: &str) -> Option<String> {
    split_parts(line).find(|part| is_year_part(part)).map(str::to_string)
}

fn parse_release(row: &Value, default_kind: ReleaseKind) -> Option<Release> {
    let renderer = row.get("musicTwoRowItemRenderer")?;
    let id = renderer.pointer("/navigationEndpoint/browseEndpoint/browseId")?.as_str()?;
    if !id.starts_with("MPRE") {
        return None;
    }
    let subtitle = text_at(renderer, "/subtitle").unwrap_or_default();
    Some(Release {
        id: id.to_string(),
        title: text_at(renderer, "/title")?,
        kind: parse_kind(&subtitle).unwrap_or(default_kind),
        year: parse_year(&subtitle),
        thumbnail: extract_best_thumbnail(renderer),
    })
}

/// Editions of the same release have ids of their own, so only true repetitions are dropped.
fn unique_releases(releases: impl Iterator<Item = Release>) -> Vec<Release> {
    let mut seen = HashSet::new();
    releases.filter(|release| seen.insert(release.id.clone())).collect()
}

fn parse_browse_target(endpoint: &Value) -> Option<BrowseTarget> {
    Some(BrowseTarget {
        browse_id: endpoint.get("browseId")?.as_str()?.to_string(),
        params: endpoint.get("params").and_then(Value::as_str).map(str::to_string),
    })
}

fn parse_release_shelf(shelf: &Value, default_kind: ReleaseKind) -> ReleaseShelf {
    let header = shelf.pointer("/header/musicCarouselShelfBasicHeaderRenderer").unwrap_or(&Value::Null);
    let more = header.pointer("/title/runs/0/navigationEndpoint/browseEndpoint")
        .or_else(|| header.pointer("/moreContentButton/buttonRenderer/navigationEndpoint/browseEndpoint"))
        .and_then(parse_browse_target);
    let rows = shelf.get("contents").and_then(Value::as_array).into_iter().flatten();
    ReleaseShelf { items: unique_releases(rows.filter_map(|row| parse_release(row, default_kind))), more }
}

/// `1.2M subscribers` and `3.4M monthly audience` are shown with a translated label.
fn leading_number(text: String) -> Option<String> {
    text.split_whitespace().next()
        .filter(|number| number.starts_with(|ch: char| ch.is_ascii_digit()))
        .map(str::to_string)
}

fn is_verified(header: &Value) -> bool {
    let mut icons = Vec::new();
    walk(header, "iconType", &mut icons);
    icons.iter().filter_map(|icon| icon.as_str()).any(|icon| VERIFIED_ICONS.contains(&icon))
}

fn parse_artist(id: &str, response: &Value) -> Option<ArtistPage> {
    let header = find_header(response, &["musicImmersiveHeaderRenderer", "musicVisualHeaderRenderer", "musicHeaderRenderer"])?;
    let name = text_at(header, "/title")?;

    let mut song_shelves = Vec::new();
    walk(response, "musicShelfRenderer", &mut song_shelves);
    let song_shelf = song_shelves.first().copied().unwrap_or(&Value::Null);
    let mut songs: Vec<MusicItem> = song_shelf.get("contents").and_then(Value::as_array).into_iter().flatten()
        .filter_map(|row| parse_item(row.get("musicResponsiveListItemRenderer")?))
        .collect();
    for song in &mut songs {
        if song.artist == UNKNOWN_ARTIST {
            song.artist = name.clone();
        }
    }
    let songs_playlist_id = ["/bottomEndpoint/browseEndpoint/browseId", "/title/runs/0/navigationEndpoint/browseEndpoint/browseId"]
        .iter()
        .find_map(|pointer| song_shelf.pointer(pointer)?.as_str()?.strip_prefix("VL"))
        .map(str::to_string);

    let mut albums = ReleaseShelf::default();
    let mut singles = ReleaseShelf::default();
    let mut related = Vec::new();
    let mut shelves = Vec::new();
    walk(response, "musicCarouselShelfRenderer", &mut shelves);
    for shelf in shelves {
        let title = text_at(shelf, "/header/musicCarouselShelfBasicHeaderRenderer/title")
            .unwrap_or_default()
            .to_lowercase();
        if title.starts_with("album") {
            albums = parse_release_shelf(shelf, ReleaseKind::Album);
        } else if title.starts_with("single") || title.starts_with("ep") {
            singles = parse_release_shelf(shelf, ReleaseKind::Single);
        } else if title.starts_with("fans might also like") || title.starts_with("related") {
            related = parse_search_entities(shelf, "artists");
            related.retain(|artist| artist.id != id);
        }
    }

    let description = text_at(header, "/description")
        .or_else(|| text_at(find_header(response, &["musicDescriptionShelfRenderer"])?, "/description"))
        .unwrap_or_default();
    Some(ArtistPage {
        id: id.to_string(),
        name,
        description,
        banner: header.get("thumbnail").map(|thumbnail| extract_wide_thumbnail(thumbnail, MAX_BANNER_WIDTH)).unwrap_or_default(),
        thumbnail: header.get("foregroundThumbnail").map(extract_best_thumbnail).unwrap_or_default(),
        subscribers: text_at(header, "/subscriptionButton/subscribeButtonRenderer/subscriberCountText").and_then(leading_number),
        monthly_listeners: text_at(header, "/monthlyListenerCount").and_then(leading_number),
        is_verified: is_verified(header),
        songs,
        songs_playlist_id,
        albums,
        singles,
        related,
    })
}

/// Profile of an artist. Only the search knows the profile picture of most artists, so it is
/// looked up there; the profile is useful without it.
pub async fn artist(artist_id: &str) -> Result<ArtistPage, String> {
    let id = validate_browse_id(artist_id)?;
    let response = post("browse", json!({ "browseId": id })).await?;
    let mut page = parse_artist(id, &response)
        .ok_or("YouTube Music has no artist profile for this channel.")?;
    if page.thumbnail.is_empty() {
        let results = super::search_entities(&page.name, "artists").await.unwrap_or_default();
        if let Some(found) = results.into_iter().find(|found| found.id == id) {
            page.thumbnail = found.thumbnail;
        }
    }
    if let Some(playlist_id) = page.songs_playlist_id.clone().filter(|_| page.songs.iter().any(|song| song.duration.is_empty())) {
        if let Ok(playlist) = super::playlist::playlist(&playlist_id).await {
            fill_durations(&mut page.songs, &playlist.page.tracks);
        }
    }
    Ok(page)
}

/// The shelf of an artist states how often a song was played instead of how long it is.
fn fill_durations(songs: &mut [MusicItem], detailed: &[MusicItem]) {
    for song in songs.iter_mut().filter(|song| song.duration.is_empty()) {
        if let Some(details) = detailed.iter().find(|other| other.video_id == song.video_id)
            .or_else(|| detailed.iter().find(|other| other.title == song.title && other.album == song.album))
        {
            song.duration = details.duration.clone();
        }
    }
}

/// Every release behind the `more` link of a shelf.
pub async fn artist_releases(browse_id: &str, params: Option<&str>) -> Result<Vec<Release>, String> {
    let mut body = json!({ "browseId": validate_browse_id(browse_id)? });
    if let Some(params) = params {
        body["params"] = json!(params);
    }
    let mut releases = Vec::new();
    let mut seen_tokens = HashSet::new();
    loop {
        let response = post_with_retry("browse", body).await?;
        let (rows, token) = read_page(&response, "grid");
        releases.extend(rows.into_iter().filter_map(|row| parse_release(row, ReleaseKind::Album)));
        match token {
            Some(token) if seen_tokens.insert(token.clone()) => body = json!({ "continuation": token }),
            _ => return Ok(unique_releases(releases.into_iter())),
        }
    }
}

fn parse_album_artists(header: &Value) -> Vec<AlbumArtist> {
    let runs = ["/straplineTextOne/runs", "/subtitle/runs"].iter()
        .find_map(|pointer| header.pointer(pointer).and_then(Value::as_array));
    let linked: Vec<AlbumArtist> = runs.into_iter().flatten()
        .filter_map(|run| {
            let id = run.pointer("/navigationEndpoint/browseEndpoint/browseId")?.as_str()?;
            Some(AlbumArtist { name: run.get("text")?.as_str()?.to_string(), id: Some(id.to_string()) })
        })
        .collect();
    if !linked.is_empty() {
        return linked;
    }
    // Compilations credit `Various Artists` without a link.
    text_at(header, "/straplineTextOne").map(|name| AlbumArtist { name, id: None }).into_iter().collect()
}

fn parse_album(id: &str, response: &Value) -> Option<AlbumPage> {
    let header = find_header(response, &["musicResponsiveHeaderRenderer", "musicDetailHeaderRenderer"])?;
    let subtitle = text_at(header, "/subtitle").unwrap_or_default();
    Some(AlbumPage {
        id: id.to_string(),
        title: text_at(header, "/title")?,
        kind: parse_kind(&subtitle).unwrap_or(ReleaseKind::Album),
        artists: parse_album_artists(header),
        year: parse_year(&subtitle),
        description: text_at(header, "/description")
            .or_else(|| text_at(header, "/description/musicDescriptionShelfRenderer/description"))
            .unwrap_or_default(),
        thumbnail: extract_best_thumbnail(header),
        tracks: Vec::new(),
    })
}

/// Rows of an album leave out what its header already says.
fn complete_album_track(track: &mut MusicItem, album: &AlbumPage) {
    if track.artist == UNKNOWN_ARTIST && !album.artists.is_empty() {
        track.artists = album.artists.iter().map(|artist| artist.name.clone()).collect();
        track.artist = track.artists.join(", ");
    }
    track.album = album.title.clone();
    track.year = album.year.clone();
    if track.thumbnail.is_empty() {
        track.thumbnail = album.thumbnail.clone();
    }
}

pub async fn album(album_id: &str) -> Result<AlbumPage, String> {
    let id = validate_browse_id(album_id)?;
    let mut response = post("browse", json!({ "browseId": id })).await?;
    let mut album = parse_album(id, &response).ok_or("YouTube Music has no details for this album.")?;
    let mut tracks = Vec::new();
    let mut seen_tokens = HashSet::new();
    loop {
        let page = parse_track_page(&response, "musicShelf");
        tracks.extend(page.tracks);
        match page.continuation {
            Some(token) if seen_tokens.insert(token.clone()) => {
                response = post_with_retry("browse", json!({ "continuation": token })).await?;
            }
            _ => break,
        }
    }
    for track in &mut tracks {
        complete_album_track(track, &album);
    }
    album.tracks = tracks;
    Ok(album)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(title: &str, subtitle: &str, browse_id: &str) -> Value {
        json!({"musicTwoRowItemRenderer": {
            "title": {"runs": [{"text": title}]},
            "subtitle": {"runs": [{"text": subtitle}]},
            "navigationEndpoint": {"browseEndpoint": {"browseId": browse_id}},
            "thumbnailRenderer": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                {"url": "https://lh3.googleusercontent.com/cover=w226-h226-l90-rj", "width": 226}
            ]}}}
        }})
    }

    fn shelf(title: &str, contents: Vec<Value>) -> Value {
        json!({"musicCarouselShelfRenderer": {
            "header": {"musicCarouselShelfBasicHeaderRenderer": {"title": {"runs": [{
                "text": title,
                "navigationEndpoint": {"browseEndpoint": {"browseId": "MPADUC1", "params": "all"}}
            }]}}},
            "contents": contents
        }})
    }

    fn column(text: &str) -> Value {
        json!({"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": text}]}}})
    }

    fn artist_response() -> Value {
        let mut album_column = column("After Hours");
        album_column["musicResponsiveListItemFlexColumnRenderer"]["text"]["runs"][0]["navigationEndpoint"] =
            json!({"browseEndpoint": {"browseId": "MPREb_1"}});
        json!({
            "header": {"musicImmersiveHeaderRenderer": {
                "title": {"runs": [{"text": "The Weeknd"}]},
                "description": {"runs": [{"text": "Canadian singer."}]},
                "subscriptionButton": {"subscribeButtonRenderer": {"subscriberCountText": {"runs": [{"text": "36.5M"}]}}},
                "monthlyListenerCount": {"runs": [{"text": "412M monthly audience"}]},
                "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                    {"url": "https://lh3.googleusercontent.com/small=w540-h225-p-l90-rj", "width": 540},
                    {"url": "https://lh3.googleusercontent.com/medium=w1440-h600-p-l90-rj", "width": 1440},
                    {"url": "https://lh3.googleusercontent.com/large=w2880-h1200-p-l90-rj", "width": 2880}
                ]}}}
            }},
            "contents": {"singleColumnBrowseResultsRenderer": {"tabs": [{"tabRenderer": {"content": {"sectionListRenderer": {"contents": [
                {"musicShelfRenderer": {
                    "title": {"runs": [{"text": "Top songs"}]},
                    "bottomEndpoint": {"browseEndpoint": {"browseId": "VLOLAK5uy_songs"}},
                    "contents": [{"musicResponsiveListItemRenderer": {
                        "flexColumns": [column("Blinding Lights"), column("The Weeknd"), column("4.5B plays"), album_column],
                        "playlistItemData": {"videoId": "video-1"}
                    }}]
                }},
                shelf("Albums", vec![card("After Hours", "2020", "MPREb_1"), card("After Hours", "2020", "MPREb_1")]),
                shelf("Singles & EPs", vec![card("Heartless", "Single • 2019", "MPREb_2"), card("Kiss Land", "EP • 2013", "MPREb_3")]),
                shelf("Fans might also like", vec![card("Drake", "50M subscribers", "UC2"), card("The Weeknd", "Me", "UC1")])
            ]}}}}]}}
        })
    }

    #[test]
    fn takes_missing_durations_from_the_song_list() {
        let song = |id: &str, title: &str, duration: &str| MusicItem {
            video_id: id.into(),
            title: title.into(),
            duration: duration.into(),
            ..MusicItem::default()
        };
        let mut songs = [song("a", "A", ""), song("video", "B", ""), song("c", "C", ""), song("d", "D", "1:00")];
        fill_durations(&mut songs, &[song("audio", "B", "3:00"), song("a", "A", "2:00"), song("d", "D", "9:00")]);
        assert_eq!(songs.map(|song| song.duration), ["2:00", "3:00", "", "1:00"]);
    }

    #[test]
    fn parses_an_artist_profile() {
        let artist = parse_artist("UC1", &artist_response()).unwrap();
        assert_eq!(artist.name, "The Weeknd");
        assert_eq!(artist.description, "Canadian singer.");
        assert_eq!(artist.subscribers.as_deref(), Some("36.5M"));
        assert_eq!(artist.monthly_listeners.as_deref(), Some("412M"));
        assert!(artist.banner.ends_with("medium=w1440-h600-p-l90-rj"));
        assert!(!artist.is_verified);
        assert_eq!(artist.songs[0].title, "Blinding Lights");
        assert_eq!(artist.songs[0].album, "After Hours");
        assert_eq!(artist.songs_playlist_id.as_deref(), Some("OLAK5uy_songs"));
        assert_eq!(artist.albums.items.len(), 1);
        assert_eq!(artist.albums.items[0].year.as_deref(), Some("2020"));
        assert_eq!(artist.albums.more.as_ref().unwrap().params.as_deref(), Some("all"));
        assert_eq!(artist.singles.items.iter().map(|item| item.kind).collect::<Vec<_>>(), [ReleaseKind::Single, ReleaseKind::Ep]);
        assert_eq!(artist.related.iter().map(|item| item.title.as_str()).collect::<Vec<_>>(), ["Drake"]);
    }

    #[test]
    fn accepts_a_profile_with_nothing_but_a_name() {
        let artist = parse_artist("UC1", &json!({"header": {"musicVisualHeaderRenderer": {"title": {"runs": [{"text": "New Artist"}]}}}})).unwrap();
        assert_eq!(artist.name, "New Artist");
        assert!(artist.description.is_empty() && artist.banner.is_empty() && artist.thumbnail.is_empty());
        assert!(artist.songs.is_empty() && artist.albums.items.is_empty() && artist.related.is_empty());
        assert!(parse_artist("UC1", &json!({})).is_none());
    }

    #[test]
    fn reads_the_verified_badge_of_the_source() {
        let header = json!({"badges": [{"musicInlineBadgeRenderer": {"icon": {"iconType": "OFFICIAL_ARTIST_BADGE"}}}]});
        assert!(is_verified(&header));
    }

    #[test]
    fn reads_pages_of_a_discography() {
        let first = json!({"gridRenderer": {
            "items": [card("One", "Album • 2024", "MPREb_1")],
            "continuations": [{"nextContinuationData": {"continuation": "next"}}]
        }});
        let (rows, token) = read_page(&first, "grid");
        assert_eq!((rows.len(), token.as_deref()), (1, Some("next")));
        let second = json!({"continuationContents": {"gridContinuation": {"items": [card("Two", "Album • 2023", "MPREb_2")]}}});
        let (rows, token) = read_page(&second, "grid");
        assert_eq!(parse_release(rows[0], ReleaseKind::Album).unwrap().title, "Two");
        assert_eq!(token, None);
    }

    #[test]
    fn completes_album_tracks_from_the_header() {
        let response = json!({"contents": {"twoColumnBrowseResultsRenderer": {
            "tabs": [{"musicResponsiveHeaderRenderer": {
                "title": {"runs": [{"text": "After Hours"}]},
                "subtitle": {"runs": [{"text": "Album"}, {"text": " • "}, {"text": "2020"}]},
                "straplineTextOne": {"runs": [{"text": "The Weeknd", "navigationEndpoint": {"browseEndpoint": {"browseId": "UC1"}}}]},
                "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [{"url": "https://example.com/cover.jpg", "width": 544}]}}}
            }}],
            "secondaryContents": {"musicShelfRenderer": {"contents": [{"musicResponsiveListItemRenderer": {
                "flexColumns": [column("Alone Again"), {"musicResponsiveListItemFlexColumnRenderer": {"text": {}}}, column("200M plays")],
                "fixedColumns": [{"musicResponsiveListItemFixedColumnRenderer": {"text": {"runs": [{"text": "4:10"}]}}}],
                "playlistItemData": {"videoId": "video-1"}
            }}]}}
        }}});
        let album = parse_album("MPREb_1", &response).unwrap();
        assert_eq!((album.title.as_str(), album.year.as_deref(), album.kind), ("After Hours", Some("2020"), ReleaseKind::Album));
        assert_eq!(album.artists[0].id.as_deref(), Some("UC1"));
        let mut track = parse_track_page(&response, "musicShelf").tracks.remove(0);
        complete_album_track(&mut track, &album);
        assert_eq!((track.artist.as_str(), track.album.as_str(), track.duration.as_str()), ("The Weeknd", "After Hours", "4:10"));
        assert_eq!(track.thumbnail, "https://example.com/cover.jpg");
    }
}
