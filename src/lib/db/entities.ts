import type { FileEntity } from '#lib/platform/file-system.ts'
import type { NativeDirectory } from '#lib/platform/native-file.ts'

export type LibraryStoreName = 'tracks' | 'albums' | 'artists' | 'playlists'

/**
 * Used in browsers where `showDirectoryPicker` is not supported.
 * `file` field is gonna be `File` in those browsers,
 * or if user has tracks from previous application version
 * where directories were not used `FileSystemHandle`.
 */
export const LEGACY_NO_NATIVE_DIRECTORY = -1

/** Special type of playlist which user cannot modify */
export const FAVORITE_PLAYLIST_ID = -1
export const FAVORITE_PLAYLIST_UUID = 'favorites'

/**
 * Used to represent unknown Artist/Album and other values inside database
 * Using ~ so when sorting items are always at the end
 */
export const UNKNOWN_ITEM = '~\0unknown'

export type UnknownItem = typeof UNKNOWN_ITEM

/**
 * Version number for the metadata schema stored in the database.
 * Increment this whenever new metadata fields are added so when rescanning tracks
 * existing tracks can be updated.
 *
 * v1: added format.codec
 *
 * v2: artwork moved out of tracks/albums into the content-addressed `images`
 * store referenced by `imageHash`.
 */
export const CURRENT_METADATA_VERSION = 2

export type StringOrUnknownItem = (string & {}) | UnknownItem

interface BaseMusicItem {
	id: number
	name: string
}

export interface ParsedTrackData {
	name: string
	album: StringOrUnknownItem
	artists: StringOrUnknownItem[]
	year: StringOrUnknownItem
	duration: number
	genre: string[]
	trackNo: number
	trackOf: number
	discNo: number
	discOf: number
	language?: string
	/** Identifies the recording. Missing on tracks scanned before this field existed. */
	isrc?: string
	imageHash?: string
	/** Public source artwork URL retained for Discord Rich Presence when a Discovery track is saved offline. */
	artworkUrl?: string
	/** @legacy Legacy inline artwork blobs. Present only on tracks scanned before metadata v2. */
	image?: {
		optimized: boolean
		small: Blob
		full: Blob
	}
	/** The online source listed this track as not playable. Irrelevant once its audio is stored. */
	isUnavailable?: boolean
	primaryColor?: number
	/** See {@link CURRENT_METADATA_VERSION}. Absent on tracks scanned before this field existed (treat as 0). */
	metadataVersion?: number
	format?: {
		codec: string
	}
}

export interface UnknownTrack extends ParsedTrackData {
	uuid: string
	file: FileEntity
	scannedAt: number
	fileName: string
	directory: number
	metadataVersion?: number
}

export interface Track extends BaseMusicItem, UnknownTrack {}

export interface Album extends BaseMusicItem {
	uuid: string
	/** See `getAlbumKey`. Missing on records that were not linked yet. */
	key?: string
	artists: string[]
	year?: string
	imageHash?: string
	/** Cover of the online source, shown when no song of the album has one that is stored. */
	artworkUrl?: string
	/** All of its songs were saved from the online catalog, downloaded or not. */
	isOnline?: boolean
	/** @legacy Legacy inline artwork blob. Present only on tracks scanned before metadata v2. */
	image?: Blob
}

export interface ImageRecord {
	/** SHA-256 hex digest of the original embedded picture bytes. Doubles as the primary key. */
	hash: string
	optimized: boolean
	full: Blob
	/** Sharp enough for grids and the player. Missing if the cover is small or was saved earlier. */
	medium?: Blob
	/** For rows of lists. */
	small: Blob
	primaryColor?: number
}

export interface Artist extends BaseMusicItem {
	uuid: string
	/** See `getArtistKey`. Missing on records that were not linked yet. */
	key?: string
}

/**
 * Where a track appears in the library. Songs that only exist online have one for as long as
 * a playlist contains them.
 */
export interface TrackLink {
	trackId: number
	/** Missing when an online song names no album. */
	albumId?: number
	artistIds: number[]
}

export interface PlaylistSource {
	type: 'youtube'
	id: string
	artworkUrl?: string
	/** Songs of the remote playlist that could not be imported. */
	unavailableCount?: number
	/** False when the import ended early, importing again completes it. */
	isComplete?: boolean
}

export interface Playlist extends BaseMusicItem {
	uuid: string
	description: string
	createdAt: number
	/** Remote playlist this one was imported from. */
	source?: PlaylistSource
}

export interface PlaylistEntry {
	id: number
	playlistId: number
	trackId: number
	addedAt: number
}

export interface PlayHistorySnapshot {
	name: string
	artist: string
	album: string
	artworkUrl: string
	/** In milliseconds, unlike `Track.duration`. */
	duration: number
	/** `stream` only exists in entries recorded by earlier versions. */
	source: 'youtube' | 'stream'
	youtubeVideoId?: string
}

export interface PlayHistoryEntry {
	id: number
	trackId: number
	playedAt: number
	/** Metadata for external tracks that are intentionally not part of the offline library. */
	snapshot?: PlayHistorySnapshot
}

/** What listening tells about a song. Never leaves the device. */
export interface SongSignal {
	/** Normalized title and artist, so that all versions of a song share one record. */
	key: string
	title: string
	artist: string
	artists: string[]
	album: string
	artworkUrl: string
	/** In milliseconds, unlike `Track.duration`. */
	duration: number
	genre?: string
	youtubeVideoId?: string
	plays: number
	completions: number
	skips: number
	/** How often it was recommended since it was last played. */
	impressions: number
	lastPlayedAt?: number
	lastSkippedAt?: number
	/** Set when the listener asked not to see it again. */
	dismissedAt?: number
	updatedAt: number
}

export type DirectoryHandle = FileSystemDirectoryHandle | NativeDirectory

export interface Directory {
	id: number
	/** A {@link NativeDirectory} in the Android app. */
	handle: DirectoryHandle
}
