// Runs the Spicy Lyrics SDK for the installed apps, which open this page in a web view of its own
// without native commands, see `src-tauri/src/spicy_lyrics_page.rs`. Spicy Lyrics only accepts
// pages of this website. Apps of every version use it, so `request` has to stay compatible.

const SDK_URL = 'https://cdn.spicylyrics.org/sdk.js'
/** The same as in `spicy-lyrics-sdk.ts`. Public by design. */
const CLIENT_KEY = 'sl_pk_u9avuT-N-Am14Jc-g9FjuhYV-gDCySoaGNZ7t9Ede18'
const METHODS = ['getLyrics', 'search']
const MAX_ANSWERS = 30

/**
 * Answers by the id of their request, undefined while the SDK still works on it. They are kept
 * for a while, because the app may miss what it is told while the page is busy.
 */
const answers = new Map()
let isCheckVisible = false
let loadAttempts = 0
let client

const loadClient = async () => {
	// Browsers remember that a module could not be loaded by its address.
	loadAttempts += 1
	const { createClient } = await import(
		loadAttempts === 1 ? SDK_URL : `${SDK_URL}?retry=${loadAttempts}`
	)

	return createClient({
		key: CLIENT_KEY,
		theme: 'dark',
		challengeContainer: '#check',
		onChallenge: (isVisible) => {
			isCheckVisible = isVisible
		},
	})
}

/** Holds the verified session of the listener, so there must only be one. */
const getClient = () => {
	client ??= loadClient().catch((error) => {
		client = undefined
		throw error
	})

	return client
}

const ask = async (method, argument) => {
	if (!METHODS.includes(method)) {
		return { error: 'invalid_argument' }
	}

	try {
		const sdk = await getClient()

		return { value: await sdk[method](argument) }
	} catch (error) {
		// Without a code, the SDK itself could not be loaded.
		return { error: typeof error?.code === 'string' ? error.code : 'network_error' }
	}
}

const forgetOldAnswers = () => {
	for (const [id, answer] of answers) {
		if (answers.size <= MAX_ANSWERS) {
			return
		}
		if (answer) {
			answers.delete(id)
		}
	}
}

window.spicyLyrics = {
	/**
	 * Starts the request when its id is new, and returns how far it is. To be called again until
	 * there is an answer.
	 */
	request({ id, method, argument, checkMessage }) {
		document.querySelector('#message').textContent = checkMessage
		if (!answers.has(id)) {
			forgetOldAnswers()
			answers.set(id, undefined)
			void ask(method, argument).then((answer) => answers.set(id, answer))
		}

		return { isCheckVisible, answer: answers.get(id) }
	},
}
