import { isAndroid } from './ua.ts'

const LOW_END_PROCESSORS = 2
const LOW_END_MEMORY_GB = 2
/** Phones share their memory with the system, and draw more pixels with less power. */
const LOW_END_ANDROID_MEMORY_GB = 4

declare global {
	interface Window {
		/** Set by the desktop app on Linux, where WebKit hides which graphics card it uses. */
		__ADI_SOFTWARE_RENDERING__?: boolean
	}
}

let hasSlowWebGl: boolean | undefined

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|basic render/i

const checkWebGl = (): boolean => {
	const context = document
		.createElement('canvas')
		.getContext('webgl', { failIfMajorPerformanceCaveat: true })
	if (!context) {
		return true
	}

	const info = context.getExtension('WEBGL_debug_renderer_info')
	const renderer: unknown = info && context.getParameter(info.UNMASKED_RENDERER_WEBGL)
	context.getExtension('WEBGL_lose_context')?.loseContext()

	return typeof renderer === 'string' && SOFTWARE_RENDERER.test(renderer)
}

/**
 * Whether the browser says that it draws WebGL without a graphics card. Creates a context the
 * first time, so only ask when one is about to be used anyway.
 */
export const isWebGlSlow = (): boolean => {
	hasSlowWebGl ??= checkWebGl()

	return hasSlowWebGl
}

/** A rough guess, browsers without `deviceMemory` only reveal the number of processors. */
export const isLowEndDevice = (): boolean => {
	if (typeof navigator === 'undefined') {
		return false
	}

	const { hardwareConcurrency, deviceMemory } = navigator as Navigator & {
		deviceMemory?: number
	}

	return (
		window.__ADI_SOFTWARE_RENDERING__ === true ||
		(hardwareConcurrency > 0 && hardwareConcurrency <= LOW_END_PROCESSORS) ||
		(deviceMemory !== undefined &&
			deviceMemory <= (isAndroid() ? LOW_END_ANDROID_MEMORY_GB : LOW_END_MEMORY_GB))
	)
}
