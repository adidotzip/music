import {
	type Client,
	type ContainerTarget,
	createClient,
	type ErrorCode,
	isSpicyLyricsError,
	type SearchQuery,
} from '@spicylyrics/client-sdk'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { requestSpicyLyricsPage } from '#lib/platform/spicy-lyrics-page.ts'
import { LyricsRequestError, type LyricsRequestErrorKind } from './request.ts'

/**
 * Public by design. It only works through the SDK and on the sites registered for it. The page for
 * the installed apps has it as well, see `static/spicy-lyrics.js`.
 */
const CLIENT_KEY = 'sl_pk_u9avuT-N-Am14Jc-g9FjuhYV-gDCySoaGNZ7t9Ede18'
const HOST = 'api.spicylyrics.org'
/** The SDK itself waits longer, so that a visitor can still pass the check for the next song. */
const REQUEST_TIMEOUT_MS = 8000
const CHALLENGE_SNACKBAR_ID = 'spicy-lyrics-challenge'

/** The service answered, but does not know the song or the id in its tags. */
const NOT_FOUND_CODES: ReadonlySet<ErrorCode> = new Set([
	'lyrics_not_found',
	'track_not_found',
	'invalid_track_id',
])

/** Every other code is an outage of the service. */
const ERROR_KINDS: Partial<Record<ErrorCode, LyricsRequestErrorKind>> = {
	timeout: 'timeout',
	network_error: 'network',
	frame_blocked: 'network',
	challenge_failed: 'network',
	challenge_unavailable: 'network',
	rate_limited: 'rate-limited',
	upstream_rate_limited: 'rate-limited',
	invalid_argument: 'invalid-response',
	invalid_request: 'invalid-response',
	invalid_response: 'invalid-response',
	key_refused: 'unauthorized',
	not_approved: 'unauthorized',
	wrong_app_type: 'unauthorized',
	origin_not_allowed: 'unauthorized',
	endpoint_disabled: 'unauthorized',
	missing_scope: 'unauthorized',
	sdk_outdated: 'unauthorized',
}

const handleChallenge = (isVisible: boolean): void => {
	if (isVisible) {
		snackbar({
			id: CHALLENGE_SNACKBAR_ID,
			message: m.playerLyricsSpicyLyricsCheck(),
			duration: false,
		})
	} else {
		snackbar.dismiss(CHALLENGE_SNACKBAR_ID)
	}
}

type LyricsClient = Pick<Client, 'getLyrics' | 'search'>

let client: Client | undefined

/** Holds the verified session of the visitor, so there must only be one. */
const getClient = (): Client => {
	client ??= createClient({
		key: CLIENT_KEY,
		theme: 'dark',
		onChallenge: handleChallenge,
	})

	return client
}

/**
 * Remote code must not get near the native commands, so the installed apps run the SDK in a web
 * view of its own, which shows the check by itself.
 */
const callPage = async <T>(method: 'getLyrics' | 'search', argument: unknown): Promise<T> => {
	try {
		return await requestSpicyLyricsPage<T>(method, argument, m.playerLyricsSpicyLyricsCheck())
	} catch (error) {
		const code = typeof error === 'string' ? error : 'internal_error'
		throw Object.assign(new Error(code), { name: 'SpicyLyricsError', code })
	}
}

const pageClient: LyricsClient = {
	getLyrics: (id) => callPage('getLyrics', id),
	search: (query) => callPage('search', query),
}

/** Where the check appears when it needs a click, in a corner of the page if there is no target. */
export const setSpicyLyricsChallengeContainer = (target: ContainerTarget): void =>
	getClient().setChallengeContainer(target)

/** The SDK cannot cancel calls, so what it still returns after that is ignored. */
const untilAborted = <T>(call: Promise<T>, signal: AbortSignal): Promise<T> =>
	new Promise((resolve, reject) => {
		const abort = () => reject(signal.reason)
		signal.addEventListener('abort', abort, { once: true })
		call.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
	})

/** Behaves like `requestJson`: undefined when there is nothing, otherwise `LyricsRequestError`. */
const request = async <T>(
	call: (sdk: LyricsClient) => Promise<T>,
	signal: AbortSignal,
): Promise<T | undefined> => {
	signal.throwIfAborted()
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
	try {
		return await untilAborted(
			call(hasOnlineCatalog() ? pageClient : getClient()),
			AbortSignal.any([signal, timeout]),
		)
	} catch (error) {
		signal.throwIfAborted()
		if (timeout.aborted) {
			throw new LyricsRequestError('timeout', HOST)
		}
		if (!isSpicyLyricsError(error)) {
			// The SDK itself could not be loaded.
			throw new LyricsRequestError('network', HOST)
		}
		if (NOT_FOUND_CODES.has(error.code)) {
			return undefined
		}

		console.warn(`Spicy Lyrics refused the request: ${error.code}`)
		throw new LyricsRequestError(ERROR_KINDS[error.code] ?? 'server', HOST)
	}
}

export const getSdkLyrics = (id: string, signal: AbortSignal): Promise<unknown> =>
	request((sdk) => sdk.getLyrics(id), signal)

export const searchSdkTracks = (query: SearchQuery, signal: AbortSignal): Promise<unknown> =>
	request((sdk) => sdk.search(query), signal)
