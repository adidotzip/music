use serde::Serialize;

/// Frames bytes for the web view: a little-endian `u32` header length, the JSON header and
/// the raw bytes. The counterpart is `src/lib/platform/frame.ts`.
pub fn encode_frame(header: &impl Serialize, body: &[u8]) -> Result<Vec<u8>, String> {
    let header = serde_json::to_vec(header).map_err(|e| e.to_string())?;
    let header_length = u32::try_from(header.len()).map_err(|e| e.to_string())?;
    let mut response = Vec::with_capacity(4 + header.len() + body.len());
    response.extend_from_slice(&header_length.to_le_bytes());
    response.extend_from_slice(&header);
    response.extend_from_slice(body);
    Ok(response)
}
