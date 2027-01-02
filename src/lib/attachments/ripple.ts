import type { Attachment } from 'svelte/attachments'
import { on } from 'svelte/events'
import { assign } from '#lib/helpers/utils/assign.ts'
import { animate, animateEmpty } from '../helpers/animations.ts'

const FADE_DURATION = 180
const SCALE_DURATION = 400

const createRippleSpan = () => {
	if (import.meta.env.SSR) {
		return null as unknown as HTMLSpanElement
	}

	const span = document.createElement('span')
	span.className = 'ripple'

	return span
}

const rippleSpan = createRippleSpan()
const activeRipples = new Map<HTMLSpanElement, boolean>()

const markForOrExitRipple = (ripple: HTMLSpanElement) => {
	const canExit = activeRipples.get(ripple)

	if (canExit) {
		const fadeAni = animate(
			ripple,
			{ opacity: 0 },
			{
				duration: FADE_DURATION,
				easing: 'linear',
			},
		)
		fadeAni.finished.then(() => {
			activeRipples.delete(ripple)
			ripple.remove()
		})
	} else {
		activeRipples.set(ripple, true)
	}
}

const TOUCH_DELAY_MS = 70
/** Shows the ripple of a touch that turned out not to scroll the page. */
let startPendingRipple: (() => void) | undefined
let pendingTimer: ReturnType<typeof setTimeout> | undefined

const settlePendingRipple = (isPressed: boolean) => {
	clearTimeout(pendingTimer)
	const start = startPendingRipple
	startPendingRipple = undefined
	if (isPressed) {
		start?.()
	}
}

const onExitHandler = (e: PointerEvent) => {
	settlePendingRipple(e.type === 'pointerup')
	if (activeRipples.size === 0) {
		return
	}

	for (const ripple of activeRipples.keys()) {
		markForOrExitRipple(ripple)
	}
}

if (!import.meta.env.SSR) {
	document.addEventListener('pointercancel', onExitHandler, { passive: true })
	document.addEventListener('pointerup', onExitHandler, { passive: true })
}

const onPointerDownHandler = (e: PointerEvent) => {
	// Only respond to main click events.
	if (e.button !== 0) {
		return
	}

	const node = e.currentTarget as HTMLElement

	if (node.hasAttribute('disabled')) {
		return
	}

	if (e.pointerType === 'touch') {
		settlePendingRipple(false)
		startPendingRipple = () => showRipple(node, e)
		pendingTimer = setTimeout(() => settlePendingRipple(true), TOUCH_DELAY_MS)
	} else {
		showRipple(node, e)
	}
}

const showRipple = (node: HTMLElement, e: PointerEvent) => {
	const rect = node.getBoundingClientRect()

	const ripple = rippleSpan.cloneNode() as HTMLSpanElement

	// Use small value and scale it up to the right size,
	// because that way less GPU memory is used
	// when container is very big.
	const realDiameter = 4
	const realRadius = realDiameter / 2

	const posX = e.clientX - rect.left
	const posY = e.clientY - rect.top

	assign(ripple.style, {
		top: `${posY - realRadius}px`,
		left: `${posX - realRadius}px`,
	})

	activeRipples.set(ripple, false)
	node.appendChild(ripple)

	// Find absolute distance from center of the click
	// to the edge of the container.
	const distanceToCX = Math.max(posX, rect.width - posX)
	const distanceToCY = Math.max(posY, rect.height - posY)
	const distanceC = Math.max(distanceToCX, distanceToCY)

	// Place square inside the container so it fills all available space,
	// then draw circle around it. This is basic idea of this calculation.
	const squareSide = distanceC * 2
	const diameter = Math.sqrt(squareSide ** 2 * 2)

	const scaleValue = diameter / realDiameter

	animate(
		ripple,
		{ transform: ['scale(0)', `scale(${scaleValue})`] },
		{
			duration: SCALE_DURATION,
			easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
			fill: 'both',
		},
	)

	animateEmpty(ripple, SCALE_DURATION - FADE_DURATION).finished.then(() =>
		markForOrExitRipple(ripple),
	)
}

export interface RippleOptions {
	stopPropagation?: boolean
}

export const ripple =
	(options: RippleOptions = {}): Attachment<HTMLElement> =>
	(node) => {
		const cleanup = on(node, 'pointerdown', (e) => {
			if (options?.stopPropagation) {
				e.stopPropagation()
			}

			onPointerDownHandler(e)
		})
		return cleanup
	}
