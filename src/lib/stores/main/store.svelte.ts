import { prefersReducedMotion } from 'svelte/motion'
import { getPersistedValue, persist } from '#lib/helpers/persist.svelte.ts'
import { isLowEndDevice } from '#lib/platform/device.ts'

export type AppMotion = 'normal' | 'reduced'
export type AppMotionOption = AppMotion | 'auto'
export type VisualEffectsOption = 'auto' | 'full' | 'reduced'

export const getPersistedLibrarySplitLayoutEnabled = (): boolean =>
	getPersistedValue('main', 'librarySplitLayoutEnabled', true)

/** @public */
export class MainStore {
	motion: AppMotionOption = $state('auto')

	get isReducedMotion(): boolean {
		return this.motion === 'auto' ? prefersReducedMotion.current : this.motion === 'reduced'
	}

	/** Picture of the playlist, album or artist on the page, whose color goes before that of the song. */
	pageArtworkSrc: string | undefined = $state()

	visualEffects: VisualEffectsOption = $state('auto')
	#isRenderingSlow: boolean = $state(false)

	/** Whether blurred and moving backgrounds are too expensive or not wanted. */
	get isReducedEffects(): boolean {
		return this.visualEffects === 'auto'
			? this.#isRenderingSlow || isLowEndDevice()
			: this.visualEffects === 'reduced'
	}

	/** Lasts until the app is opened again, the device might only be busy at the moment. */
	reportSlowRendering(): void {
		this.#isRenderingSlow = true
	}

	pickColorFromArtwork: boolean = $state(true)

	/** Looking up covers discloses what is played to a third party, so it is opt-in. */
	animatedArtworkEnabled: boolean = $state(false)

	customThemePaletteHex: string | null = $state(null)

	appInstallPromptEvent: BeforeInstallPromptEvent | null = $state(null)

	librarySplitLayoutEnabled: boolean = $state(true)

	constructor() {
		persist('main', this, [
			'motion',
			'visualEffects',
			'pickColorFromArtwork',
			'animatedArtworkEnabled',
			'customThemePaletteHex',
			'librarySplitLayoutEnabled',
		])
	}
}
