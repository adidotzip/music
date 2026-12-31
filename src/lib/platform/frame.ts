const HEADER_LENGTH_BYTES = 4

/**
 * Splits a native response: a little-endian `u32` header length, a JSON header and raw bytes.
 * Sending bytes keeps songs from being held in memory several times over as base64 text.
 * The counterpart is `src-tauri/src/framing.rs`.
 */
export const decodeFrame = <Header>(
	response: ArrayBuffer,
): { header: Header; body: Uint8Array<ArrayBuffer> } | undefined => {
	if (response.byteLength < HEADER_LENGTH_BYTES) {
		return undefined
	}

	const headerLength = new DataView(response).getUint32(0, true)
	const bodyOffset = HEADER_LENGTH_BYTES + headerLength
	if (bodyOffset > response.byteLength) {
		return undefined
	}

	const header = new Uint8Array(response, HEADER_LENGTH_BYTES, headerLength)

	return {
		header: JSON.parse(new TextDecoder().decode(header)) as Header,
		body: new Uint8Array(response, bodyOffset),
	}
}
