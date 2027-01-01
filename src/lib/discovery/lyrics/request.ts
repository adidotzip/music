import { requestLyricsService } from '#lib/platform/lyrics-service.ts'

const REQUEST_TIMEOUT_MS = 8000
const MAX_ATTEMPTS = 2
const RETRY_DELAY_MS = 400
const NOT_FOUND = 404
const UNAUTHORIZED = 401
const FORBIDDEN = 403
const TOO_MANY_REQUESTS = 429
const FIRST_SERVER_ERROR = 500

export type LyricsRequestErrorKind =
	| 'network'
	| 'timeout'
	| 'server'
	| 'rate-limited'
	| 'unauthorized'
	| 'invalid-response'

/** Names only the host, neither the song nor anything secret, so that it can be logged. */
export class LyricsRequestError extends Error {
	override name = 'LyricsRequestError'
	readonly kind: LyricsRequestErrorKind
	readonly retryAfterSeconds: number | undefined

	constructor(kind: LyricsRequestErrorKind, host: string, retryAfterSeconds?: number) {
		super(`${host}: ${kind}`)
		this.kind = kind
		this.retryAfterSeconds = retryAfterSeconds
	}
}

const wait = (milliseconds: number, signal: AbortSignal): Promise<void> =>
	new Promise((resolve, reject) => {
		const abort = () => {
			clearTimeout(timer)
			reject(signal.reason)
		}
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', abort)
			resolve()
		}, milliseconds)
		signal.addEventListener('abort', abort, { once: true })
	})

const getErrorKind = (status: number): LyricsRequestErrorKind => {
	if (status === UNAUTHORIZED || status === FORBIDDEN) {
		return 'unauthorized'
	}

	if (status === TOO_MANY_REQUESTS) {
		return 'rate-limited'
	}

	return status >= FIRST_SERVER_ERROR ? 'server' : 'invalid-response'
}

const requestOnce = async (url: URL, signal: AbortSignal): Promise<unknown> => {
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
	let response: Awaited<ReturnType<typeof requestLyricsService>>
	try {
		response = await requestLyricsService(url.href, AbortSignal.any([signal, timeout]))
	} catch {
		signal.throwIfAborted()
		throw new LyricsRequestError(timeout.aborted ? 'timeout' : 'network', url.host)
	}

	if (response.status === NOT_FOUND) {
		return undefined
	}

	if (response.status < 200 || response.status >= 300) {
		throw new LyricsRequestError(
			getErrorKind(response.status),
			url.host,
			response.retryAfter,
		)
	}

	try {
		return JSON.parse(response.body) as unknown
	} catch {
		throw new LyricsRequestError('invalid-response', url.host)
	}
}

/** Waiting again after a timeout would take too long, and the others fail the same way again. */
const isRetryable = (error: unknown): boolean =>
	error instanceof LyricsRequestError && (error.kind === 'network' || error.kind === 'server')

/** Resolves to undefined when the service does not know the song. */
export const requestJson = async (
	base: string,
	params: Record<string, string | undefined>,
	signal: AbortSignal,
): Promise<unknown> => {
	const url = new URL(base)
	for (const [name, value] of Object.entries(params)) {
		if (value) {
			url.searchParams.set(name, value)
		}
	}

	for (let attempt = 1; ; attempt += 1) {
		try {
			return await requestOnce(url, signal)
		} catch (error) {
			if (attempt === MAX_ATTEMPTS || !isRetryable(error)) {
				throw error
			}

			const delay = RETRY_DELAY_MS * 2 ** (attempt - 1)
			await wait(delay + Math.random() * delay, signal)
		}
	}
}
