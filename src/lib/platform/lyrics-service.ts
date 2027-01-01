import { hasOnlineCatalog, invokeNative } from './desktop.ts'

export interface LyricsHttpResponse {
	status: number
	body: string
	/** Seconds until the service wants to be asked again. */
	retryAfter: number | undefined
}

type NativeLyricsHttpResponse = Omit<LyricsHttpResponse, 'retryAfter'> & {
	retryAfter: number | null
}

let lastRequestId = 0

const requestNative = async (url: string, signal: AbortSignal): Promise<LyricsHttpResponse> => {
	signal.throwIfAborted()
	lastRequestId += 1
	const requestId = lastRequestId
	const cancel = () => {
		void invokeNative('lyrics_cancel', { requestId }).catch(() => {})
	}
	signal.addEventListener('abort', cancel, { once: true })
	try {
		const response = await invokeNative<NativeLyricsHttpResponse>('lyrics_request', {
			requestId,
			url,
		})
		signal.throwIfAborted()

		return { ...response, retryAfter: response.retryAfter ?? undefined }
	} catch (error) {
		signal.throwIfAborted()
		throw error
	} finally {
		signal.removeEventListener('abort', cancel)
	}
}

const requestInBrowser = async (url: string, signal: AbortSignal): Promise<LyricsHttpResponse> => {
	const response = await fetch(url, {
		signal,
		credentials: 'omit',
		referrerPolicy: 'no-referrer',
	})
	const retryAfter = Number(response.headers.get('retry-after') ?? Number.NaN)

	return {
		status: response.status,
		body: await response.text(),
		retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
	}
}

/** Asks a lyrics service. The installed apps do this natively, where no CORS rules apply. */
export const requestLyricsService = (
	url: string,
	signal: AbortSignal,
): Promise<LyricsHttpResponse> =>
	hasOnlineCatalog() ? requestNative(url, signal) : requestInBrowser(url, signal)
