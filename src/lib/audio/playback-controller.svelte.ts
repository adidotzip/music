import type { FileLoadFailReason } from '#lib/helpers/file-resolver.ts'
import { isAbortError } from '#lib/helpers/utils/errors.ts'
import type { AudioGraph } from './audio-graph.svelte.ts'
import type { AudioEngineOptions } from './engine.ts'
import {
	AudioBufferEngine,
	createAudioBufferEngine,
	supportsBufferEngine,
} from './engine-buffer.svelte.ts'
import { createHTMLAudioEngine, type HTMLAudioEngine } from './engine-html.svelte.ts'
import { createYouTubeAudioEngine, type YouTubeAudioEngine } from './engine-youtube.svelte.ts'

type AudioEngine = AudioBufferEngine | HTMLAudioEngine | YouTubeAudioEngine

type TrackLoaderResult =
	| { status: 'loaded'; file: File; codec: string; duration: number }
	| { status: 'stream'; url: string; codec: string; duration: number }
	| { status: 'youtube'; videoId: string; duration: number }
	| { status: FileLoadFailReason }

type TrackLoadReason = 'load' | 'preload'

export type TrackLoader = (trackId: number, reason: TrackLoadReason) => Promise<TrackLoaderResult>

type EngineLoadResult =
	| { status: 'loaded'; engine: AudioEngine }
	| { status: 'aborted' }
	| { status: 'failed'; reason: FileLoadFailReason }

interface EngineStateIdle {
	status: 'idle'
}
interface EngineStateLoading {
	status: 'loading'
	trackId: number
	controller: AbortController
}
interface EngineStateReady {
	status: 'ready'
	trackId: number
	engine: AudioEngine
	controller: AbortController
}
interface EngineStateFailed {
	status: 'failed'
	trackId: number
	reason: Fi¶»§q«^