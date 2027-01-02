<script lang="ts" module>
	import { ripple } from '#lib/attachments/ripple.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import type { IconType } from './icon/Icon.svelte'
	import Icon from './icon/Icon.svelte'
	import { focusLibrarySearch, type MobileDestination } from './mobile-destination.ts'
</script>

<script lang="ts">
	interface Props {
		active: MobileDestination | undefined
		hrefs: Record<MobileDestination, string>
		class?: ClassValue
	}

	const mainStore = useMainStore()
	const { active, hrefs, class: className }: Props = $props()

	interface NavItem {
		id: MobileDestination
		label: string
		icon: IconType
	}

	const tabs: NavItem[] = [
		{ id: 'home', label: m.navigationHome(), icon: 'home' },
		...(hasOnlineCatalog()
			? [{ id: 'discovery', label: m.discoveryTitle(), icon: 'compass' } as const]
			: []),
		{ id: 'library', label: m.library(), icon: 'libraryMusic' },
		{ id: 'settings', label: m.settings(), icon: 'cogOutline' },
	]

	const activeTab = $derived(tabs.findIndex(({ id }) => id === active))
	/** While no tab is active the indicator fades out where it was. */
	let lastTab = $state(untrack(() => activeTab))
	$effect.pre(() => {
		if (activeTab >= 0) {
			lastTab = activeTab
		}
	})

	/** Opening the same page again would only repeat its transition. */
	const reselect = (event: MouseEvent, id: MobileDestination) => {
		if (new URL(hrefs[id], location.href).href !== location.href) {
			return
		}

		event.preventDefault()
		if (id === 'search') {
			focusLibrarySearch()
		} else {
			window.scrollTo({ top: 0, behavior: mainStore.isReducedMotion ? 'instant' : 'smooth' })
		}
	}
</script>

<div class={['w-full px-4 sm:hidden', className]}>
	<nav
		data-part="bottom-navigation"
		aria-label={m.libraryNavigation()}
		class="pointer-events-auto mx-auto flex max-w-100 items-center gap-2 active-view-regular:view-name-[bottom-bar]"
	>
		<div
			class="tabs relative flex min-w-0 grow rounded-full bg-secondaryContainer p-1 text-onSecondaryContainer shadow-lg"
			style:--tabs={tabs.length}
			style:--active-tab={Math.max(0, lastTab)}
		>
			<div
				class={['indicator rounded-full bg-primary', activeTab < 0 && 'opacity-0']}
				aria-hidden="true"
			></div>
			{#each tabs as { id, label, icon } (id)}
				<a
					href={hrefs[id]}
					aria-current={id === active ? 'page' : undefined}
					class={[
						'interactable flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 transition-colors duration-200',
						id === active && 'text-onPrimary',
					]}
					{@attach ripple()}
					onclick={(event) => reselect(event, id)}
				>
					<Icon type={icon} />
					<span class="max-w-full truncate text-label-sm tracking-normal">{label}</span>
				</a>
			{/each}
		</div>

		<a
			href={hrefs.search}
			aria-current={active === 'search' ? 'page' : undefined}
			aria-label={m.librarySearch()}
			class={[
				'interactable flex size-16 shrink-0 items-center justify-center rounded-full shadow-lg transition-colors duration-200',
				active === 'search'
					? 'bg-primary text-onPrimary'
					: 'bg-secondaryContainer text-onSecondaryContainer',
			]}
			{@attach ripple()}
			onclick={(event) => reselect(event, 'search')}
		>
			<Icon type="magnify" />
		</a>
	</nav>
</div>

<style lang="postcss">
	@reference '../../app.css';

	.indicator {
		position: absolute;
		inset-block: --spacing(1);
		left: --spacing(1);
		width: calc((100% - --spacing(2)) / var(--tabs));
		transform: translateX(calc(var(--active-tab) * 100%));
		transition:
			transform 383ms var(--ease-spatialFast),
			opacity 150ms var(--ease-effects);
	}
</style>
