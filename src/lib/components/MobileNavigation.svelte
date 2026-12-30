<script lang="ts" module>
	import { ripple } from '#lib/attachments/ripple.ts'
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
		hasLabel?: boolean
	}

	const items: NavItem[] = [
		{ id: 'search', label: m.librarySearch(), icon: 'magnify', hasLabel: true },
		{ id: 'home', label: m.navigationHome(), icon: 'homeOutline' },
		{ id: 'library', label: m.library(), icon: 'libraryMusic', hasLabel: true },
		{ id: 'settings', label: m.settings(), icon: 'cogOutline' },
	]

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

<div class={['mobile-navigation w-full px-4 sm:hidden', className]}>
	<nav
		aria-label={m.libraryNavigation()}
		class="pointer-events-auto mx-auto flex max-w-100 rounded-full border border-outlineVariant/20 bg-surfaceContainer shadow-lg active-view-regular:view-name-[bottom-bar]"
	>
		{#each items as { id, label, icon, hasLabel } (id)}
			<a
				href={hrefs[id]}
				aria-current={id === active ? 'page' : undefined}
				aria-label={hasLabel ? undefined : label}
				class={[
					'item interactable flex h-12 min-w-12 items-center justify-center rounded-full transition-colors duration-200',
					hasLabel ? `labeled ${id}` : 'w-12 shrink-0',
					id === 'search' && 'grow',
					id === active && 'bg-primary/25 text-primary',
					id !== active &&
						(id === 'search'
							? 'bg-surfaceContainerHighest text-onSurface'
							: 'bg-surfaceContainerHigh text-onSurface'),
				]}
				{@attach ripple()}
				onclick={(event) => reselect(event, id)}
			>
				<Icon type={icon} />
				{#if hasLabel}
					<span class={['label truncate text-label-lg', id === active && 'font-semibold']}>
						{label}
					</span>
				{/if}
			</a>
		{/each}
	</nav>
</div>

<style lang="postcss">
	@reference '../../app.css';

	.mobile-navigation {
		container-type: inline-size;
	}

	nav {
		gap: --spacing(2);
		padding: --spacing(2.5);
	}

	.labeled {
		gap: --spacing(2);
		padding-inline: --spacing(3.5);
	}

	@container (width < --theme(--breakpoint-xs)) {
		nav {
			gap: --spacing(1.5);
			padding: --spacing(2);
		}

		.labeled {
			gap: --spacing(1.5);
			padding-inline: --spacing(2.5);
		}
	}

	/* The smallest phones only have room for one label. */
	@container (width <= --theme(--breakpoint-xss)) {
		.library .label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}
</style>
