//! Tells the player where a streamed song can be loaded from. It asks by itself, also when no
//! page is open, so this is called through JNI and not by a command.

use jni::objects::{JClass, JString};
use jni::sys::{jint, jstring};
use jni::JNIEnv;
use serde_json::json;

use crate::innertube::{self, STREAM_CLIENTS};

/// Nothing is left to try when there is no such client.
fn resolve(video_id: &str, client: usize) -> Option<serde_json::Value> {
    let app = STREAM_CLIENTS.get(client)?;
    let stream = tauri::async_runtime::block_on(innertube::player(video_id, app));

    Some(match stream {
        Ok(player) => json!({ "url": player.audio_url, "userAgent": app.user_agent }),
        Err(error) => json!({ "error": error }),
    })
}

#[no_mangle]
pub extern "system" fn Java_me_adidotzip_music_android_RustStreamResolver_resolveStream(
    mut env: JNIEnv,
    _class: JClass,
    video_id: JString,
    client: jint,
) -> jstring {
    let Ok(video_id) = env.get_string(&video_id).map(String::from) else {
        return std::ptr::null_mut();
    };
    usize::try_from(client)
        .ok()
        .and_then(|client| resolve(&video_id, client))
        .and_then(|answer| env.new_string(answer.to_string()).ok())
        .map_or(std::ptr::null_mut(), JString::into_raw)
}
