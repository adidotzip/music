// Uses the app like a listener would, on a running emulator with the `default` system image:
// adds a folder in the picker of the system, plays it, leaves the app, removes it from the
// recent apps and comes back. Expects a debug build, whose web view can be inspected.
//
//   node scripts/check-android-app.mjs path/to/app.apk [folder for screenshots]

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PACKAGE = 'me.adidotzip.music'
const DEVTOOLS_PORT = 9333
const TIMEOUT_MS = 60_000
const SONG_SECONDS = 12
const STREAMED_VIDEO = 'dQw4w9WgXcQ'
const SONGS = ['One', 'Two', 'Three']

const NODE = /<node[^>]*>/g
const NODE_TEXT = / text="([^"]*)"/
const NODE_BOUNDS = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/
const PLAYING_STATE = /state=PlaybackState \{state=(?:PLAYING\()?3/
const SESSION_DESCRIPTION = /metadata:.*description=([^\n]*)/
const RECENT_TASK = new RegExp(`Task\\{[^}]*#(\\d+)[^}]*${PACKAGE}`)
const MUSIC_FOLDER = /^Music$/
const USE_FOLDER = /^use this folder$/i
const ALLOW = /^allow$/i
const ANY_SONG = /Song \w+/
const AUDIO_FOCUS = /focus/i

const [apk, screenshots = 'android-screenshots'] = process.argv.slice(2)
mkdirSync(screenshots, { recursive: true })

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 2 ** 26 })
const shell = (command) => adb('shell', command).trim()
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const waitFor = async (what, check) => {
	const end = Date.now() + TIMEOUT_MS
	let lastError
	while (Date.now() < end) {
		try {
			const result = await check()
			if (result) {
				console.log(`✓ ${what}`)

				return result
			}
		} catch (error) {
			lastError = error
		}
		await sleep(500)
	}
	throw new Error(`Waited in vain: ${what}`, { cause: lastError })
}

const takeScreenshot = (name) => {
	const image = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 2 ** 26 })
	writeFileSync(join(screenshots, `${name}.png`), image)
}

/** Evaluates code in the page of the app. */
const evaluate = async (expression) => {
	const [pid] = shell(`pidof ${PACKAGE}`).split(' ')
	adb('forward', `tcp:${DEVTOOLS_PORT}`, `localabstract:webview_devtools_remote_${pid}`)
	const targets = await (await fetch(`http://127.0.0.1:${DEVTOOLS_PORT}/json`)).json()
	const page = targets.find(({ type }) => type === 'page')
	const socket = new WebSocket(page.webSocketDebuggerUrl)
	try {
		await new Promise((resolve, reject) => {
			socket.onopen = resolve
			socket.onerror = reject
		})
		const response = new Promise((resolve) => {
			socket.onmessage = ({ data }) => resolve(JSON.parse(data))
		})
		socket.send(
			JSON.stringify({
				id: 1,
				method: 'Runtime.evaluate',
				params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
			}),
		)
		const { result } = await response
		if (result.exceptionDetails) {
			throw new Error(
				JSON.stringify(result.exceptionDetails.exception ?? result.exceptionDetails),
			)
		}

		return result.result.value
	} finally {
		socket.close()
	}
}

const clickText = (text) =>
	evaluate(`(() => {
		const element = [...document.querySelectorAll('button, a')]
			.find((element) => element.textContent.includes(${JSON.stringify(text)}))
		element?.click()
		return Boolean(element)
	})()`)

/** Taps something outside of the web view, such as in the file picker. */
const tapSystem = async (pattern) => {
	await waitFor(`tap ${pattern}`, () => {
		shell('uiautomator dump /sdcard/window.xml')
		const nodes = shell('cat /sdcard/window.xml').match(NODE) ?? []
		const node = nodes.find((node) => pattern.test(NODE_TEXT.exec(node)?.[1] ?? ''))
		const bounds = node && NODE_BOUNDS.exec(node)
		if (!bounds) {
			return false
		}

		const [left, top, right, bottom] = bounds.slice(1).map(Number)
		shell(`input tap ${(left + right) / 2} ${(top + bottom) / 2}`)

		return true
	})
}

/** What the lock screen and Bluetooth devices know. */
const getSession = () => {
	const dump = shell('dumpsys media_session')
	const session = dump.slice(dump.indexOf(`package=${PACKAGE}`))

	return {
		isPlaying: PLAYING_STATE.test(session),
		description: SESSION_DESCRIPTION.exec(session)?.[1] ?? '',
	}
}

const isPlaying = (title) => {
	const session = getSession()

	return session.isPlaying && session.description.startsWith(`Song ${title}`)
}

const openApp = () => shell(`am start -W -n ${PACKAGE}/.MainActivity`)
const isPageReady = () => evaluate(`document.querySelector('#mini-player') !== null`)
const getMiniPlayer = () => evaluate(`document.querySelector('#mini-player').innerText`)

/** Silence as 16 bit mono with an ID3 tag. */
const createSong = (title) => {
	const rate = 8000
	const frame = (id, text) => {
		const body = Buffer.concat([Buffer.from([3]), Buffer.from(text)])
		const header = Buffer.alloc(10)
		header.write(id)
		header.writeUInt32BE(body.length, 4)

		return Buffer.concat([header, body])
	}
	const frames = Buffer.concat([
		frame('TIT2', `Song ${title}`),
		frame('TPE1', 'Band'),
		frame('TALB', 'Album'),
	])
	const tag = Buffer.concat([
		Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, frames.length]),
		frames,
	])
	const audio = Buffer.alloc(rate * 2 * SONG_SECONDS)
	const format = Buffer.alloc(16)
	format.writeUInt16LE(1, 0)
	format.writeUInt16LE(1, 2)
	format.writeUInt32LE(rate, 4)
	format.writeUInt32LE(rate * 2, 8)
	format.writeUInt16LE(2, 12)
	format.writeUInt16LE(16, 14)
	const chunk = (id, body) => {
		const header = Buffer.alloc(8)
		header.write(id)
		header.writeUInt32LE(body.length, 4)

		return Buffer.concat([header, body, Buffer.alloc(body.length % 2)])
	}

	return chunk(
		'RIFF',
		Buffer.concat([
			Buffer.from('WAVE'),
			chunk('fmt ', format),
			chunk('data', audio),
			chunk('id3 ', tag),
		]),
	)
}

/** YouTube refuses most data centers, so this says what happens and never fails. */
const checkStreaming = async () => {
	const search = await evaluate(`Promise.race([
		window.__TAURI__.core.invoke('innertube_search', { query: 'never gonna give you up' })
			.then((songs) => songs.length + ' songs found', (error) => 'search failed: ' + error),
		new Promise((resolve) => setTimeout(resolve, 60_000, 'search timed out')),
	])`)
	console.log(`- ${search}`)

	shell('logcat -c')
	await evaluate(`window.__TAURI__.core.invoke('plugin:adi-android|play_item', {
		revision: 1_000_000, positionMs: 0, play: true, item: {
			entryId: 1_000_000, trackId: -1, uri: 'adi-stream://youtube/${STREAMED_VIDEO}',
			title: 'Song Streamed', durationMs: 0,
		},
	})`)
	const end = Date.now() + 2 * TIMEOUT_MS
	while (!isPlaying('Streamed') && Date.now() < end) {
		await sleep(1000)
	}
	if (isPlaying('Streamed')) {
		console.log('✓ a song streams')

		return
	}

	const session = shell('dumpsys media_session')
	console.log('- the song does not stream here:')
	console.log(session.slice(session.indexOf(`package=${PACKAGE}`)).slice(0, 1500))
	console.log(shell('logcat -d -s AdiPlayback AdiStream'))
	console.log(
		shell('dumpsys audio')
			.split('\n')
			.filter((line) => AUDIO_FOCUS.test(line))
			.slice(-40)
			.join('\n'),
	)
}

const addMusic = () => {
	const folder = mkdtempSync(join(tmpdir(), 'adi-music-songs-'))
	shell('mkdir -p /sdcard/Music/Album')
	for (const [index, title] of SONGS.entries()) {
		const file = join(folder, `${index + 1}.wav`)
		writeFileSync(file, createSong(title))
		adb('push', file, `/sdcard/Music/Album/${index + 1}.wav`)
	}
}

const run = async () => {
	addMusic()
	adb('install', '-r', apk)
	shell(`pm clear ${PACKAGE}`)
	openApp()
	await waitFor('the interface starts', isPageReady)
	await waitFor('the page knows the system bars', () =>
		evaluate(
			`parseFloat(document.documentElement.style.getPropertyValue('--native-inset-top')) > 0`,
		),
	)
	takeScreenshot('welcome')
	await clickText('Let me in')

	await evaluate(`document.querySelector('nav a[href$="/settings"]').click()`)
	await waitFor('the settings offer a folder', () => clickText('Add music folder'))
	await tapSystem(MUSIC_FOLDER)
	await tapSystem(USE_FOLDER)
	await tapSystem(ALLOW)
	await waitFor('the folder is scanned', () =>
		evaluate(`document.body.innerText.includes('${SONGS.length} tracks')`),
	)
	takeScreenshot('settings')

	await evaluate(`document.querySelector('nav a').click()`)
	await waitFor('the songs have their titles', () =>
		evaluate(`document.body.innerText.includes('Song One')`),
	)
	takeScreenshot('home')
	await evaluate(`[...document.querySelectorAll('*')]
		.findLast((element) => element.textContent.trim() === 'Song One').click()`)
	await waitFor('the first song plays', () => isPlaying('One'))
	await waitFor('the page shows it', async () => (await getMiniPlayer()).includes('Song One'))
	takeScreenshot('playing')

	shell('input keyevent KEYCODE_HOME')
	// By title, "Three" comes after "One".
	await waitFor('the next song plays in the background', () => isPlaying('Three'))
	shell('cmd media_session dispatch pause')
	await waitFor('a media button pauses', () => !getSession().isPlaying)
	shell('cmd media_session dispatch play')
	await waitFor('a media button plays', () => getSession().isPlaying)

	openApp()
	await waitFor('the page followed', async () => (await getMiniPlayer()).includes('Song Three'))

	await evaluate(`document.querySelector('nav a[href$="/settings"]').click()`)
	await waitFor('the equalizer opens', () => clickText('Open equalizer'))
	await waitFor('it is open', () => evaluate(`document.querySelector('dialog[open]') !== null`))
	await sleep(1000)
	takeScreenshot('equalizer')
	shell('input keyevent KEYCODE_BACK')
	await waitFor('back closes the equalizer', () =>
		evaluate(`document.querySelector('dialog') === null && location.pathname === '/settings'`),
	)
	shell('input keyevent KEYCODE_BACK')
	await waitFor('back leaves the page', () => evaluate(`location.pathname !== '/settings'`))

	shell('settings put system accelerometer_rotation 0')
	shell('settings put system user_rotation 1')
	await waitFor('the page turns', () => evaluate('innerWidth > innerHeight'))
	await sleep(1000)
	takeScreenshot('landscape')
	await waitFor('the song goes on', () => getSession().isPlaying)
	shell('settings put system user_rotation 0')

	const task = RECENT_TASK.exec(shell('dumpsys activity recents'))
	shell(`am stack remove ${task[1]}`)
	await sleep(3000)
	await waitFor('music goes on after the app was swiped away', () => getSession().isPlaying)
	openApp()
	await waitFor('the interface comes back', isPageReady)
	await waitFor('it shows what plays', async () => ANY_SONG.test(await getMiniPlayer()))
	takeScreenshot('reopened')
	await waitFor('it controls the player', async () => {
		await evaluate(`document.querySelector('#mini-player button[aria-label="Pause"]')?.click()`)

		return !getSession().isPlaying
	})

	await waitFor('and starts it again', async () => {
		await evaluate(`document.querySelector('#mini-player button[aria-label="Play"]')?.click()`)

		return getSession().isPlaying
	}).catch((error) => {
		console.log(shell('logcat -d -s AdiPlayback'))
		console.log(
			shell('dumpsys audio')
				.split('\n')
				.filter((line) => AUDIO_FOCUS.test(line))
				.slice(0, 60)
				.join('\n'),
		)
		throw error
	})
	await checkStreaming()

	const crashes = shell('logcat -d -b crash')
	if (crashes.includes(PACKAGE)) {
		throw new Error(crashes)
	}
}

try {
	await run()
	console.log('The Android app works.')
} catch (error) {
	takeScreenshot('failure')
	writeFileSync(join(screenshots, 'logcat.txt'), adb('logcat', '-d'))
	writeFileSync(join(screenshots, 'media-session.txt'), shell('dumpsys media_session'))
	console.error(adb('logcat', '-d', '-t', '300', '*:W'))
	throw error
}
