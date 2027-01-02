use serde::Serialize;

/// Frames bytes for the web view: a little-endian `u32` header length, the JSON header and
/// the raw bytes. The counterpart is `src/lib/platform/frame.ts`.
///
/// Takes the body over instead of copying it, songs can have hundreds of megabytes.
pub fn encode_frame(header: &impl Serialize, mut body: Vec<u8>) -> Result<Vec<u8>, String> {
    let header = serde_json::to_vec(header).map_err(|e| e.to_string())?;
    let header_length = u32::try_from(header.len()).map_err(|e| e.to_string())?;
    let prefix = [&header_length.to_le_bytes(), header.as_slice()].concat();
    // Would otherwise make space for twice the size.
    body.reserve_exact(prefix.len());
    body.splice(0..0, prefix);
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_in_the_memory_of_the_body() {
        let mut body = Vec::with_capacity(1024);
        body.extend_from_slice(b"audio");
        let memory = body.as_ptr();
        let frame = encode_frame(&"header", body).unwrap();

        assert_eq!(frame.as_ptr(), memory);
        assert_eq!(frame, b"\x08\0\0\0\"header\"audio");
    }
}
