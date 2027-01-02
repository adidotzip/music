use serde::Serialize;

use crate::framing::encode_frame;

/// Largest song the web view stores in its offline library.
pub const MAX_AUDIO_BYTES: usize = 300 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioInfo {
    pub duration_seconds: u64,
    pub mime_type: String,
    pub extension: Option<String>,
    pub saved_path: Option<String>,
    /// Why the copy in the Music folder is missing although the download succeeded.
    pub save_error: Option<String>,
}

/// The counterpart is `src/lib/discovery/audio-download.ts`.
pub fn encode_audio(info: &AudioInfo, audio: Vec<u8>) -> Result<Vec<u8>, String> {
    encode_frame(info, audio)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_header_and_audio() {
        let info = AudioInfo {
            duration_seconds: 12,
            mime_type: "audio/mp4".into(),
            extension: Some("m4a".into()),
            saved_path: None,
            save_error: None,
        };
        let response = encode_audio(&info, vec![1, 2, 3]).unwrap();
        let length = u32::from_le_bytes(response[..4].try_into().unwrap()) as usize;
        let header: serde_json::Value = serde_json::from_slice(&response[4..4 + length]).unwrap();
        assert_eq!(header["durationSeconds"], 12);
        assert_eq!(header["mimeType"], "audio/mp4");
        assert_eq!(&response[4 + length..], [1, 2, 3]);
    }
}
