import { decodeFrame } from '#lib/platform/frame.ts'

const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'webm', 'opus', 'ogg', 'flac', 'aac'] as const

export type AudioExtension = (typeof AUDIO_EXTENSIONS)[number]

export interface AudioDownloadInfo {
	durationSeconds: number
	mimeType: string
	extension?: string
	savedPath?: string | null
	saveError?: string | null
}

export interface AudioDownload {
	audio: Blob
	extension: AudioExtension
	durationSeconds: number
	savedPath: string | undefined
	/** Why the copy in the Music folder is missing although there is audio. */
	saveError: string | undefined
}

export const normalizeExtension = (
	extension: string | undefined,
	mimeType: string,
): AudioExtension => {
	const known = AUDIO_EXTENSIONS.find((item) => item === extension?.toLowerCase())
	if (known) {
		return known
	}

	if (mimeType.includes('webm')) {
		return 'webm'
	}

	if (mimeType.includes('mpeg')) {
		return 'mp3'
	}

	return mimeType.includes('opus') ? 'opus' : 'm4a'
}

export const decodeAudioDownload = (response: ArrayBuffer): AudioDownload => {
	const frame = decodeFrame<AudioDownloadInfo>(response)
	if (!frame || frame.body.length === 0) {
		throw new Error(m.discoveryErrorEmptyAudio())
	}

	const { header: info, body } = frame

	return {
		audio: new Blob([body], { type: info.mimeType }),
		extension: normalizeExtension(info.extension, info.mimeType),
		durationSeconds: info.durationSeconds,
		savedPath: info.savedPath ?? undefined,
		saveError: info.saveError ?? undefined,
	}
}
