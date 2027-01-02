import { cubicOut } from 'svelte/easing'
import type { TransitionConfig } from 'svelte/transition'

/** The listener or the system asked for it. `setupTheme` keeps the attribute up to date. */
export const isMotionReduced = (): boolean =>
	document.documentElement.hasAttribute('data-reduced-motion')

/**
 * Like `element.animate`, but ends right away when motion is reduced. Style sheets have a rule for
 * that, which does not reach animations started by scripts.
 */
export const animate = (
	element: Element,
	keyframes: Keyframe[] | PropertyIndexedKeyframes,
	options: KeyframeAnimationOptions,
): Animation =>
	element.animate(
		keyframes,
		isMotionReduced() ? { ...options, duration: 0, delay: 0, easing: 'linear' } : options,
	)

interface AppearOptions {
	/** Pixels it comes from below, or from above if negative. */
	y?: number
	duration?: number
}

/** Svelte transition for content that takes the place of a placeholder or is added to a page. */
export const appear = (
	_node: Element,
	{ y = 0, duration = 200 }: AppearOptions = {},
): TransitionConfig => ({
	duration: isMotionReduced() ? 0 : duration,
	easing: cubicOut,
	css: (t, u) => `opacity: ${t};${y === 0 ? '' : ` translate: 0 ${u * y}px;`}`,
})

/** Keeps an element in place while its successor appears on top of it. */
export const linger = (_node: Element, { duration = 300 } = {}): TransitionConfig => ({
	duration: isMotionReduced() ? 0 : duration,
})

/** @public */
export const animateEmpty = (
	element: Element,
	options: number | KeyframeAnimationOptions,
): Animation => element.animate(null, options)

export interface SequenceKeyframeAnimationOptions extends KeyframeAnimationOptions {
	/** '<' means start at the same time as previous animation */
	at?: '<'
}

export type AnimationSequence = [
	Element,
	Keyframe[] | PropertyIndexedKeyframes,
	SequenceKeyframeAnimationOptions?,
]

export interface AnimationSequenceOptions {
	defaultOptions?: KeyframeAnimationOptions
}

export const timeline = async (
	sequence: readonly AnimationSequence[],
	sequenceOptions: AnimationSequenceOptions = {},
): Promise<Animation[]> => {
	const animations: readonly [Animation, runWithPrevious: boolean][] = sequence.map(
		([element, keyframes, options]) => {
			const animation = animate(element, keyframes, {
				...sequenceOptions.defaultOptions,
				...options,
			})
			animation.pause()

			return [animation, options?.at === '<']
		},
	)

	const promises: Promise<Animation>[] = []
	for (const [animation, runWithPrevious] of animations) {
		if (!runWithPrevious) {
			await promises.at(-1)
		}

		animation.play()
		promises.push(animation.finished)
	}

	return Promise.all(promises)
}

const easings = [
	'standard',
	'outgoing40',
	'incoming80',
	'incoming80outgoing40',
	'standardDecelerate',
	'standardAccelerate',
	'spatial',
	'spatialFast',
	'effects',
] as const
type EasingName = (typeof easings)[number]
let cachedEasings: Record<EasingName, string> | null = null

/** @public */
export const getEasing = (easing: EasingName) => {
	if (cachedEasings) {
		return cachedEasings[easing]
	}

	const styles = window.getComputedStyle(document.documentElement)

	cachedEasings = {} as Record<EasingName, string>
	for (const easing of easings) {
		const value = styles.getPropertyValue(`--e-${easing}`).trim()
		invariant(value, `Easing ${easing} not found in CSS variables`)

		cachedEasings[easing] = value
	}

	return cachedEasings[easing]
}

interface AnimateBackdropOptions {
	isOut?: boolean
	duration?: number
	easing?: string
}

/** @public */
export const animateBackdrop = (
	dialog: HTMLDialogElement,
	options: AnimateBackdropOptions = {},
) => {
	const { isOut = false, duration = 300, easing = 'linear' } = options
	try {
		animate(
			dialog,
			{
				opacity: isOut ? [1, 0] : [0, 1],
			},
			{
				pseudoElement: '::backdrop',
				duration,
				easing,
				fill: isOut ? 'forwards' : undefined,
			},
		)
	} catch (err) {
		// Firefox does not support pseudo-element animations
		// https://bugzilla.mozilla.org/show_bug.cgi?id=1770591
		if (import.meta.env.DEV) {
			console.warn(err)
		}
	}
}
