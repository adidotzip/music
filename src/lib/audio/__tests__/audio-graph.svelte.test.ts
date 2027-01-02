import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioGraph } from '../audio-graph.svelte.ts'

const IDLE_DELAY_MS = 10_000

const createNode = () => ({ connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1 } })

class ContextMock {
	state: AudioContextState = 'running'
	destination = {}
	createGain = vi.fn(createNode)
	suspend = vi.fn(async () => {
		await Promise.resolve()
		this.state = 'suspended'
	})
	resume = vi.fn(async () => {
		await Promise.resolve()
		this.state = 'running'
	})
	close = vi.fn()
}

let graph: AudioGraph
let context: ContextMock

beforeEach(() => {
	vi.useFakeTimers()
	vi.stubGlobal('AudioContext', ContextMock)
	graph = new AudioGraph()
	context = graph.context as unknown as ContextMock
})

afterEach(() => {
	graph.dispose()
	vi.useRealTimers()
	vi.unstubAllGlobals()
	vi.clearAllMocks()
})

describe('AudioGraph', () => {
	it('suspends the context once nothing has played for a while', async () => {
		graph.suspendWhenIdle()
		await vi.advanceTimersByTimeAsync(IDLE_DELAY_MS - 1)
		expect(context.suspend).not.toHaveBeenCalled()

		await vi.advanceTimersByTimeAsync(1)
		expect(context.state).toBe('suspended')

		await graph.resume()
		expect(context.state).toBe('running')
	})

	it('stays awake between two songs', async () => {
		graph.suspendWhenIdle()
		await vi.advanceTimersByTimeAsync(IDLE_DELAY_MS / 2)
		await graph.resume()
		await vi.advanceTimersByTimeAsync(IDLE_DELAY_MS * 2)

		expect(context.suspend).not.toHaveBeenCalled()
	})

	it('resumes a context that is only about to be suspended', async () => {
		const suspended = graph.suspend()
		expect(context.state).toBe('running')
		await Promise.all([graph.resume(), suspended])

		expect(context.resume).toHaveBeenCalledOnce()
	})

	it('suspends a context that is only about to be resumed', async () => {
		await graph.suspend()
		const resumed = graph.resume()
		expect(context.state).toBe('suspended')
		await Promise.all([resumed, graph.suspend()])

		expect(context.state).toBe('suspended')
		expect(context.suspend).toHaveBeenCalledTimes(2)
	})
})
