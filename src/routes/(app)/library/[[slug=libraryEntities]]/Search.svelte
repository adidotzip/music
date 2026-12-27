<script lang="ts">
	import { goto } from '$app/navigation'
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import IconButton from '#lib/components/IconButton.svelte'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import Separator from '#lib/components/Separator.svelte'
	import { debounce } from '#lib/helpers/utils/debounce.ts'
	import { navigateToExternal } from '#lib/helpers/utils/navigate.ts'
	import type { PageData } from './$types.ts'

	interface Props {
		name: string
		sortOptions: PageData['sortOptions']
		store: PageData['store']
	}

	const { name, sortOptions, store }: Props = $props()

	const searchHandler = debounce((e: InputEvent) => {
		const term = (e.target as HTMLInputElement).value

		store.searchTerm = term
		queueMicrotask(() => {
			window.scrollTo({ top: 0, behavior: 'instant' })
		})
	}, 300)

	const generalMenuItems = () => {
		const menuItems = [
			{
				label: m.settings(),
				action: () => {
					goto(resolve('/settings'))
				},
			},
			{
				label: m.about(),
				action: () => {
					goto(resolve('/about'))
				},
			},
			{
				label: m.foundAnIssue(),
				action: () => {
					navigateToExternal('https://github.com/minht11/local-music-pwa/issues/new')
				},
			},
		]

		return menuItems
	}

	const sortMenuItems = $derived.by(() =>
		sortOptions().map((option) => ({
			label: option.name,
			selected: store.sortByKey === option.key,
			action: () =¶»§q«^