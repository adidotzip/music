<script lang="ts">
	import { goto } from '$app/navigation'
	import { resolve } from '$app/paths'
	import { page } from '$app/state'
	import MenuButton, { type MenuItem } from '#lib/components/MenuButton.svelte'
	import { focusLibrarySearch, SEARCH_HASH } from '#lib/components/mobile-destination.ts'
	import { debounce } from '#lib/helpers/utils/debounce.ts'
	import { navigateToExternal } from '#lib/helpers/utils/navigate.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import type { PageData } from './$types.ts'

	interface Props {
		name: string
		sortOptions: PageData['sortOptions']
		store: PageData['store']
	}

	const { name, sortOptions, store }: Props = $props()

	const isSearchPage = $derived(page.url.hash === SEARCH_HASH)
	$effect(() => {
		if (!isSearchPage) {
			return
		}

		focusLibrarySearch()

		// The full list is shown again after leaving the search.
		return () => {
			store.searchTerm = ''
		}
	})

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
					void goto(resolve('/(app)/settings'))
				},
			},
			{
				label: m.about(),
				action: () => {
					void goto(resolve('/(app)/about'))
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

	const sortMenuItems = (): MenuItem[] => [
		...sortOptions().map((option) => ({
			label: option.name,
			selected: store.sortByKey === option.key,
			action: () => {
				store.sortByKey = option.key
			},
		})),
		{ separator: true },
		{
			label: m.libraryToggleSortOrder(),
			selected: store.order === 'desc',
			action: () => {
				store.order = store.order === 'asc' ? 'desc' : 'asc'
			},
		},
	]
</script>

<div
	class="search-bar @container sticky top-[calc(--spacing(2)+var(--safe-area-inset-top))] z-1 mt-2 mb-4 ml-auto isolate flex w-full max-w-125 min-w-0 items-center gap-2 rounded-2xl border border-outlineVariant/45 bg-surfaceContainerHigh px-2 shadow-sm sm:gap-3"
>
	<input
		value={store.searchTerm}
		type="text"
		name="search"
		data-library-search
		placeholder={`${m.librarySearch()} ${name.toLowerCase()}`}
		aria-label={`${m.librarySearch()} ${name.toLowerCase()}`}
		class="h-12 min-w-0 flex-1 rounded-xl bg-transparent pl-3 text-body-md placeholder:text-onSurface/54 focus:outline-none focus-visible:outline-none"
		inputmode="search"
		enterkeyhint="search"
		autocapitalize="off"
		autocomplete="off"
		oninput={(e) => searchHandler(e as unknown as InputEvent)}
		onkeydown={(e) => {
			// The results are there already, only the keyboard of a phone is in their way.
			if (e.key === 'Enter' && !e.isComposing) {
				e.currentTarget.blur()
			}
		}}
	>

	<MenuButton icon="sort" tooltip={m.libraryOpenSortMenu()} menuItems={sortMenuItems} />

	<!-- Phones have the settings in their navigation. -->
	<div class={[isMobile() && 'max-sm:hidden']}>
		<MenuButton tooltip={m.libraryOpenApplicationMenu()} menuItems={generalMenuItems} width={200} />
	</div>
</div>

<style>
	/*
		In Chrome when position sticky is focused it would scroll the page
		https://stackoverflow.com/questions/72742581/scrolling-bug-when-focusing-element-inside-position-sticky-container
	*/
	:global(html):has(.search-bar:focus-within) {
		scroll-padding-block-start: 0;
	}

	.search-bar {
		transition:
			border-color 180ms ease,
			background-color 180ms ease,
			box-shadow 180ms ease;
	}

	.search-bar:focus-within {
		border-color: color-mix(in srgb, var(--color-primary) 72%, var(--color-outlineVariant));
		background-color: var(--color-surfaceContainerHigh);
		box-shadow: none;
	}

	:global(.search-bar input),
	:global(.search-bar input:focus),
	:global(.search-bar input:focus-visible) {
		outline: none !important;
		box-shadow: none !important;
		border: 0 !important;
	}
</style>
