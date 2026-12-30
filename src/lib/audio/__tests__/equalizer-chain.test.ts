import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioGraph } from '../audio-graph.svelte.ts'
import { createEqualizerSettings, EqualizerChain } from '../equalizer-chain.ts'

class ParamMock {
	value = 1
	setTargetAtTime = (value: number) => {
		this.value = value
	}
}

class NodeMock {
	readonly outputs = new Set<NodeMock>()
	readonly gain = new ParamMock()
	readonly frequency = new ParamMock()
	readonly Q = new ParamMock()
	type = ''
	readonly kind: string
	constructor(kind: string) {
		this.kind = kind
	}
	connect = (node: NodeMock) => {
		this.outputs.add(node)
	}
	disconnect = (node: NodeMock) => {
		this.outputs.delete(node)
	}
}

class ContextMock {
	state = 'running'
	currentTime = 0
	readonly destination = new NodeMock('destination')
	readonly sources: NodeMock[] = []
	createGain = () => new NodeMock('gain')
	createBiquadFilter = () => new NodeMock('filter')
	createMediaElementSource = () => {
		const source = new NodeMock('source')
		this.sources.push(source)

		return source
	}
	resume = async () => {}
}

interface AudiblePath {
	level: number
	filters: [frequency: number, q: number, gain: number][]
}

/** Follows the connections from a node to an end and leaves out what is silent. */
const getAudiblePaths = (from: NodeMock, to: NodeMock): AudiblePath[] => {
	const walk = (node: NodeMock, path: AudiblePath): AudiblePath[] => {
		const next: AudiblePath = {
			level: node.kind === 'gain' ? path.level * node.gain.value : path.level,
			filters:
				node.kind === 'filter'
					? [...path.filters, [node.frequency.value, node.Q.value, node.gain.value]]
					: path.filters,
		}

		return node === to ? [next] : [...node.outputs].flatMap((output) => walk(output, next))
	}

	return walk(from, { level: 1, filters: [] }).filter(({ level }) => level > 0)
}

const BASS_BOOST = [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]

beforeEach(() => {
	vi.useFakeTimers()
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

describe('createEqualizerSettings', () => {
	it('needs no processing when flat', () => {
		expect(createEqualizerSettings(Array.from({ length: 10 }, () => 0))).toBeNull()
	})

	it('makes room for what overlapping bands boost together', () => {
		const preampDb = 20 * Math.log10(createEqualizerSettings(BASS_BOOST)?.preamp ?? 0)

		expect(preampDb).toBeLessThan(-6)
		expect(preampDb).toBeGreaterThan(-12)
	})

	it('does not lower the volume of a pure cut', () => {
		expect(createEqualizerSettings([-6, 0, 0, 0, 0, 0, 0, 0, 0, -3])?.preamp).toBeCloseTo(1, 2)
	})
})

describe('EqualizerChain', () => {
	const create = () => {
		const chain = new EqualizerChain(new ContextMock() as unknown as AudioContext)
		const getPaths = () =>
			getAudiblePaths(chain.input as unknown as NodeMock, chain.output as unknown as NodeMock)

		return { chain, getPaths }
	}

	it('processes everything exactly once', () => {
		const { chain, getPaths } = create()
		const settings = createEqualizerSettings(BASS_BOOST)
		chain.setSettings(settings)
		chain.setSettings(settings)

		const [path, ...others] = getPaths()
		expect(others).toEqual([])
		expect(path?.level).toBe(settings?.preamp)
		expect(path?.filters.map(([, , gain]) => gain)).toEqual(BASS_BOOST)
	})

	it('cuts the filters off when it is turned off', () => {
		const { chain, getPaths } = create()
		chain.setSettings(createEqualizerSettings(BASS_BOOST))
		chain.setSettings(null)
		vi.runAllTimers()

		expect(getPaths()).toEqual([{ level: 1, filters: [] }])
		expect(chain.input).toHaveProperty('outputs.size', 1)
	})

	it('stays on when it is turned off and on again quickly', () => {
		const { chain, getPaths } = create()
		chain.setSettings(createEqualizerSettings(BASS_BOOST))
		chain.setSettings(null)
		chain.setSettings(createEqualizerSettings(BASS_BOOST))
		vi.runAllTimers()

		expect(getPaths()).toHaveLength(1)
		expect(getPaths()[0]?.filters).toHaveLength(10)
	})
})

describe('AudioGraph', () => {
	it('applies settings from before it existed, to everything that is played', () => {
		const context = new ContextMock()
		vi.stubGlobal('AudioContext', function AudioContextMock() {
			return context
		})
		const graph = new AudioGraph()
		graph.setEqualizer(createEqualizerSettings(BASS_BOOST))

		const paths = getAudiblePaths(graph.inputNode as unknown as NodeMock, context.destination)
		expect(paths).toHaveLength(1)
		expect(paths[0]?.filters.map(([, , gain]) => gain)).toEqual(BASS_BOOST)
	})
})

describe('equalizer of the YouTube frame', () => {
	const script = readFileSync(
		resolve(process.cwd(), 'src-tauri/src/youtube-equalizer.js'),
		'utf8',
	)

	class MediaMock {
		currentSrc = 'blob:https://www.youtube.com/id'
	}

	const load = ({ hostname = 'www.youtube.com', state = 'running' } = {}) => {
		const context = new ContextMock()
		context.state = state
		const createContext = vi.fn(function AudioContextMock() {
			return context
		})
		const parent = { postMessage: vi.fn() }
		const listeners: Record<string, (event: unknown) => void> = {}
		const mediaListeners: Record<string, (event: unknown) => void> = {}
		runInNewContext(script, {
			window: {
				parent,
				AudioContext: createContext,
				HTMLMediaElement: MediaMock,
				addEventListener: (type: string, listener: (event: unknown) => void) => {
					listeners[type] = listener
				},
			},
			document: {
				addEventListener: (type: string, listener: (event: unknown) => void) => {
					mediaListeners[type] = listener
				},
			},
			location: { hostname, origin: `https://${hostname}` },
			setTimeout,
			clearTimeout,
		})

		return {
			context,
			createContext,
			parent,
			send: (adiEqualizer: unknown, origin = 'http://localhost:4321') => {
				listeners.message?.({ source: parent, origin, data: { adiEqualizer } })
			},
			play: async (media = new MediaMock()) => {
				mediaListeners.playing?.({ target: media })
				await vi.advanceTimersByTimeAsync(5000)

				return media
			},
			getPaths: () =>
				context.sources.flatMap((source) => getAudiblePaths(source, context.destination)),
			getStates: () =>
				parent.postMessage.mock.calls
					.map(([message]) => message.adiEqualizerState)
					.filter(Boolean),
		}
	}

	it('sounds the same as the one of the app', async () => {
		const settings = createEqualizerSettings([6, -3, 4, 2, 0, 1, 0, -12, 0, 12])
		const frame = load()
		frame.send(settings)
		await frame.play()

		const chain = new EqualizerChain(new ContextMock() as unknown as AudioContext)
		chain.setSettings(settings)
		expect(frame.getPaths()).toEqual(
			getAudiblePaths(
				chain.input as unknown as NodeMock,
				chain.output as unknown as NodeMock,
			),
		)
		expect(frame.getStates()).toContain('active')
	})

	it('does not touch the audio while it is off', async () => {
		const frame = load()
		frame.send(null)
		await frame.play()

		expect(frame.createContext).not.toHaveBeenCalled()
	})

	it('starts and stops while a song plays', async () => {
		const frame = load()
		const media = await frame.play()
		frame.send(createEqualizerSettings(BASS_BOOST))
		await vi.advanceTimersByTimeAsync(500)
		expect(frame.getPaths()[0]?.filters).toHaveLength(10)

		frame.send(null)
		await frame.play(media)
		expect(frame.getPaths()).toEqual([{ level: 1, filters: [] }])
		expect(frame.context.sources).toHaveLength(1)
	})

	it.each([
		['the context does not start', { state: 'suspended' }, new MediaMock()],
		[
			'the audio comes from another site',
			{},
			Object.assign(new MediaMock(), { currentSrc: 'https://cdn.example/audio' }),
		],
	])('leaves the sound alone and says so if %s', async (_reason, options, media) => {
		const frame = load(options)
		frame.send(createEqualizerSettings(BASS_BOOST))
		await frame.play(media)

		expect(frame.context.sources).toEqual([])
		expect(frame.getStates()).toContain('unavailable')
	})

	it('ignores other sites', async () => {
		expect(load({ hostname: 'example.com' }).parent.postMessage).not.toHaveBeenCalled()

		const frame = load()
		frame.send(createEqualizerSettings(BASS_BOOST), 'https://attacker.example')
		await frame.play()
		expect(frame.createContext).not.toHaveBeenCalled()
	})
})
