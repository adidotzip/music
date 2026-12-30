//! Lists that YouTube Music delivers in pages: playlists, albums and discographies.

use serde::Serialize;
use serde_json::Value;

use super::parse::{parse_item, walk, MusicItem};

/// One page of songs.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackPage {
    pub tracks: Vec<MusicItem>,
    /// Rows that name no video, such as deleted and private ones.
    pub skipped: usize,
    /// Token of the next page, absent on the last one.
    pub continuation: Option<String>,
}

/// The rows of a page. The first page nests them in a shelf or grid named `container`. Further
/// pages arrive either as `<container>Continuation` or as rows to append to the first page.
fn page_rows<'a>(response: &'a Value, container: &str) -> (Vec<&'a Value>, Vec<&'a Value>) {
    let mut containers = Vec::new();
    walk(response, &format!("{container}Renderer"), &mut containers);
    walk(response, &format!("{container}Continuation"), &mut containers);
    let mut appended = Vec::new();
    walk(response, "appendContinuationItemsAction", &mut appended);

    let rows = containers.iter()
        .flat_map(|container| [container.get("contents"), container.get("items")])
        .chain(appended.iter().map(|action| action.get("continuationItems")))
        .flatten()
        .filter_map(Value::as_array)
        .flatten()
        .collect();
    (containers, rows)
}

/// Token found in `continuations`, the older way of announcing a further page.
pub fn next_continuation_data(container: &Value) -> Option<String> {
    container.get("continuations")?.as_array()?.iter().find_map(|continuation| {
        continuation.pointer("/nextContinuationData/continuation")
            .and_then(Value::as_str)
            .map(str::to_string)
    })
}

/// Rows of one page and the token of the next one.
pub fn read_page<'a>(response: &'a Value, container: &str) -> (Vec<&'a Value>, Option<String>) {
    let (containers, rows) = page_rows(response, container);
    let token = rows.iter()
        .filter_map(|row| row.get("continuationItemRenderer"))
        .find_map(|item| {
            let mut commands = Vec::new();
            walk(item, "continuationCommand", &mut commands);
            commands.iter().find_map(|command| command.get("token")?.as_str().map(str::to_string))
        })
        .or_else(|| containers.into_iter().find_map(next_continuation_data));
    (rows, token)
}

pub fn parse_track_page(response: &Value, container: &str) -> TrackPage {
    let (rows, continuation) = read_page(response, container);
    let mut page = TrackPage { continuation, ..TrackPage::default() };
    for row in rows {
        if let Some(track) = row.get("musicResponsiveListItemRenderer").and_then(parse_item) {
            page.tracks.push(track);
        } else if row.get("continuationItemRenderer").is_none() {
            page.skipped += 1;
        }
    }
    page
}

/// Ids are sent to YouTube Music as they are.
pub fn validate_browse_id(id: &str) -> Result<&str, String> {
    let id = id.trim();
    let is_valid = (2..=200).contains(&id.len())
        && id.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-');
    if is_valid { Ok(id) } else { Err("Invalid YouTube Music identifier.".into()) }
}
