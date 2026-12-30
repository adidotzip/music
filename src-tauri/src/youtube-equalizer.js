// Streamed songs play inside the frame of YouTube. The page of the app cannot reach their
// audio there, so this applies its equalizer from within that frame. Mirrors
// `src/lib/audio/equalizer-chain.ts`, which also calculates the settings.
{
	const YOUTUBE_HOST = /(^|\.)youtube(-nocookie)?\.com$/
	const PLAYER_PAGE_ORIGIN =
		/^(?:http:\/\/(?:localhost|127\.0\.0\.1):\d+|tauri:\/\/localhost|https:\/\/tauri\.localhost)$/
	const SMOOTHING_SECONDS = 0.015
	const BYPASS_DELAY_MS = 150
	const START_TIMEOUT_MS = 3000

	const createChain = (context) => {
		const input = context.createGain()
		const output = context.createGain()
		const dry = context.createGain()
		input.connect(dry)
		dry.connect(output)
		let wet
		let isActive = false
		let bypassTimer

		const ramp = (param, value) =>
			param.setTargetAtTime(value, context.currentTime, SMOOTHING_SECONDS)

		const createWetPath = (bands) => {
			const preamp = context.createGain()
			const filters = bands.map(({ frequency, q }) => {
				const filter = context.createBiquadFilter()
				filter.type = 'peaking'
				filter.frequency.value = frequency
				filter.Q.value = q
				filter.gain.value = 0
				return filter
			})
			const gain = context.createGain()
			gain.gain.value = 0
			let node = preamp
			for (const filter of filters) {
				node.connect(filter)
				node = filter
			}
			node.connect(gain)
			gain.connect(output)
			return { preamp, filters, gain }
		}

		const setSettings = (settings) => {
			if (!settings) {
				if (isActive) {
					isActive = false
					ramp(dry.gain, 1)
					ramp(wet.gain.gain, 0)
					bypassTimer = setTimeout(() => input.disconnect(wet.preamp), BYPASS_DELAY_MS)
				}
				return
			}
			wet ??= createWetPath(settings.bands)
			ramp(wet.preamp.gain, settings.preamp)
			for (const [index, filter] of wet.filters.entries()) {
				ramp(filter.gain, settings.bands[index]?.gain ?? 0)
			}
			if (!isActive) {
				isActive = true
				clearTimeout(bypassTimer)
				input.connect(wet.preamp)
				ramp(wet.gain.gain, 1)
				ramp(dry.gain, 0)
			}
		}

		return { input, output, setSettings }
	}

	;(() => {
		const isYouTube = YOUTUBE_HOST.test(location.hostname)
		if (window === window.parent || !isYouTube || !window.AudioContext) {
			return
		}

		let settings = null
		let playerOrigin = '*'
		let media
		let context
		let chain
		let pending
		const connected = new WeakSet()

		const report = (state) =>
			window.parent.postMessage({ adiEqualizerState: state }, playerOrigin)

		/** Audio of another site would come out silent, and that cannot be undone. */
		const isReadable = (element) =>
			element.currentSrc.startsWith('blob:') ||
			element.currentSrc.startsWith(`${location.origin}/`)

		/** An element that is connected to a context which does not run would be silent. */
		const startContext = async () => {
			context ??= new window.AudioContext()
			if (context.state !== 'running') {
				await Promise.race([
					context.resume(),
					new Promise((resolve) => setTimeout(resolve, START_TIMEOUT_MS)),
				])
			}
			return context.state === 'running'
		}

		const connect = async () => {
			if (!(await startContext())) {
				report('unavailable')
				return
			}
			if (!settings || connected.has(media)) {
				return
			}
			if (!isReadable(media)) {
				report('unavailable')
				return
			}
			if (!chain) {
				chain = createChain(context)
				chain.output.connect(context.destination)
			}
			chain.setSettings(settings)
			const element = media
			context.createMediaElementSource(element).connect(chain.input)
			connected.add(element)
			report('active')
		}

		// Without an equalizer the audio is left alone completely.
		const update = () => {
			chain?.setSettings(settings)
			if (media && connected.has(media)) {
				if (context.state !== 'running') {
					void context.resume()
				}
				if (settings) {
					report('active')
				}
				return
			}
			if (settings && media?.currentSrc && !pending) {
				pending = connect()
					.catch(() => report('unavailable'))
					.finally(() => {
						pending = undefined
					})
			}
		}

		// Media events do not bubble, but can be captured. YouTube may replace its element.
		for (const type of ['loadedmetadata', 'play', 'playing']) {
			document.addEventListener(
				type,
				(event) => {
					if (event.target instanceof window.HTMLMediaElement) {
						media = event.target
						update()
					}
				},
				true,
			)
		}

		window.addEventListener('message', (event) => {
			const isFromPlayerPage =
				event.source === window.parent && PLAYER_PAGE_ORIGIN.test(event.origin)
			if (!isFromPlayerPage || event.data?.adiEqualizer === undefined) {
				return
			}
			playerOrigin = event.origin
			settings = event.data.adiEqualizer
			update()
		})
		window.parent.postMessage({ adiEqualizerRequest: true }, '*')
	})()
}
