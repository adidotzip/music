import type { Plugin } from 'vite'
import { LOCALE_MODULE_ID } from './vite-i18n/constants.ts'

/** Chunks below this size are merged with similar ones. */
const MIN_CHUNK_BYTES = 12 * 1024

/**
 * Modules that the same pages need share a chunk, so opening the app does not load all of it.
 *
 * Only for the browser: the chunks can import each other, which the server build, whose modules
 * do not run in a fixed order, does not survive.
 * @public
 */
export const splitClientChunksPlugin = (): Plugin => ({
	name: 'vite-plugin-split-client-chunks',
	apply: 'build',
	outputOptions(options) {
		if (this.environment.name !== 'client') {
			return options
		}

		const { codeSplitting } = options
		const splitting = typeof codeSplitting === 'object' ? codeSplitting : {}

		return {
			...options,
			strictExecutionOrder: true,
			codeSplitting: {
				...splitting,
				groups: [
					...(splitting.groups ?? []),
					{
						name: 'shared',
						entriesAware: true,
						entriesAwareMergeThreshold: MIN_CHUNK_BYTES,
						// SvelteKit needs a separate chunk for its dynamically loaded runtime, and
						// only the chosen language is loaded.
						test: (id) =>
							!(id.includes('/runtime/client/') || id.includes(LOCALE_MODULE_ID)),
					},
				],
			},
		}
	},
})
