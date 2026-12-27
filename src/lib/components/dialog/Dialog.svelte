<script module lang="ts">
	import type { AnimationConfig } from 'svelte/animate'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'
	import { type AnimationSequence, animateBackdrop, timeline } from '#lib/helpers/animations.ts'

	export interface DialogOpenAccessor<S> {
		get: () => S | null
		close: () => void
	}

	export type DialogOpen<S = unknown> = DialogOpenAccessor<S> | boolean

	export type DialogData<Open extends DialogOpen> =
		Open extends DialogOpenAccessor<infer S> ? S : undefined

	interface DialogBaseProps<Data> {
		title?: string | ((data: Data) => string)
		icon?: IconType
		class?: ClassValue
		header?: Snippet<[{ data: Data; close: () => void }]>
		children?: Snippet<[{ data: Data; close: () => void }]>
	}

	export interface DialogProps<Open extends DialogOpen> extends DialogBaseProps<DialogData<Open>> {
		open: Open
	}
</script>

<script lang="ts" generics="Open extends DialogOpen">
	let {
		open = $bindable(false) as Open,
		title,
		icon,
		class: className,
		header,
		children,
	}: DialogProps<Open> = $props()

	type UnwrapOpen =
		| {
				isOpen: true
				data: DialogData<Open>
		  }
		| {
				isOpen: false
				data: null
		  }

	const state = $derived.by(() => {
		if (typeof open === 'boolean') {
			return {
				isOpen: open,
				data: undefined,
			} as UnwrapOpen
		}

		const data = open.get()

		return {
			isOpen: data !== null,
			data,
		} as UnwrapOpen
	})

	const titleText = $derived.by(() => {
		if (typeof title === 'fun¶»§q«^