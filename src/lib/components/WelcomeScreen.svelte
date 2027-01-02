<script lang="ts" module>
	const BUMPS = 12
	const BUMP_DEPTH = 3.5
	const RADIUS = 44
	const POINTS = BUMPS * 16

	/** A circle with a wavy edge, like the shapes of Material 3 Expressive. */
	const WAVY_CIRCLE = `M${Array.from({ length: POINTS }, (_, index) => {
		const angle = (index / POINTS) * 2 * Math.PI
		const radius = RADIUS + BUMP_DEPTH * Math.cos(BUMPS * angle)

		return `${(50 + radius * Math.cos(angle)).toFixed(2)} ${(50 + radius * Math.sin(angle)).toFixed(2)}`
	}).join('L')}Z`
</script>

<script lang="ts">
	import { onMount } from 'svelte'
	import { ripple } from '#lib/attachments/ripple.ts'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import { appear } from '#lib/helpers/animations.ts'
	import { isAndroidApp } from '#lib/platform/desktop.ts'
	import { getLocale, type Locale, setLocale } from '#i18n/runtime'
	import { LANGUAGES } from './languages.ts'

	const STORAGE_KEY = 'adi-music-welcome-v1'

	const isAndroid = isAndroidApp()
	let isVisible = $state(false)

	const details = [
		{ title: m.welcomeLibraryTitle(), text: m.welcomeLibraryText() },
		{
			title: isAndroid ? m.androidWelcomeStorageTitle() : m.welcomeStorageTitle(),
			text: isAndroid ? m.androidWelcomeStorageText() : m.welcomeStorageText(),
		},
		{
			title: m.welcomeAccountTitle(),
			text: isAndroid ? m.androidWelcomeAccountText() : m.welcomeAccountText(),
		},
	]

	onMount(() => {
		try {
			const progress = localStorage.getItem(STORAGE_KEY)
			const hasExistingAppData = Object.keys(localStorage).some((key) =>
				key.startsWith('snaeplayer-'),
			)
			// The app stores data of its own from the first start on, and choosing a language loads
			// the page again, so it has to be known that the screen was not finished yet.
			isVisible = progress === 'shown' || (progress === null && !hasExistingAppData)
			if (progress === null) {
				localStorage.setItem(STORAGE_KEY, isVisible ? 'shown' : 'accepted')
			}
		} catch (error) {
			console.warn('Could not read welcome preferences from browser storage.', error)
			isVisible = true
		}
	})

	const enterApp = () => {
		try {
			localStorage.setItem(STORAGE_KEY, 'accepted')
		} catch (error) {
			console.warn('Could not save the welcome preference.', error)
		}
		isVisible = false
	}

	const open = (dialog: HTMLDialogElement) => {
		dialog.showModal()
		// Otherwise the first control would be, and look as if something was chosen already.
		dialog.focus()
	}
</script>

{#if isVisible}
	<dialog
		{@attach open}
		data-part="welcome"
		tabindex="-1"
		aria-labelledby="welcome-title"
		aria-describedby="welcome-description"
		class="m-0 size-full max-h-none max-w-none overflow-x-hidden overflow-y-auto overscroll-contain border-none bg-surfaceContainerLowest p-0 text-onSurface outline-none!"
		closedby="none"
		oncancel={(event) => event.preventDefault()}
		onclose={({ currentTarget }) => {
			// Older browsers only let a page prevent the first attempt to close it.
			if (isVisible) {
				open(currentTarget)
			}
		}}
		transition:appear={{ duration: 300 }}
	>
		<div class="shapes pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
			<svg viewBox="0 0 100 100" class="wavy text-primary"><path d={WAVY_CIRCLE} /></svg>
			<svg viewBox="0 0 100 100" class="round text-onSurface">
				<circle cx="50" cy="50" r="49" />
			</svg>
		</div>

		<div class="content relative flex min-h-full flex-col px-6 sm:px-16">
			<div class="mt-auto flex w-full max-w-130 flex-col" in:appear={{ y: 32, duration: 500 }}>
				<h1 id="welcome-title" class="text-display-md font-normal! text-balance sm:text-display-lg">
					{m.welcomeTitle()}
				</h1>
				<p id="welcome-description" class="mt-4 text-body-lg text-onSurfaceVariant">
					{m.welcomeDescription()}
				</p>

				<div class="-mx-3 mt-8 flex flex-col">
					<label
						class="language relative flex min-h-14 items-center gap-4 rounded-2xl px-3 transition-colors hover:bg-onSurface/8"
					>
						<Icon type="language" class="text-primary" />
						<span class="sr-only">{m.settingsLanguage()}</span>
						<select
							class="h-14 min-w-0 grow cursor-pointer appearance-none bg-transparent text-title-lg"
							value={getLocale()}
							onchange={({ currentTarget }) => setLocale(currentTarget.value as Locale)}
						>
							{#each LANGUAGES as { value, name } (value)}
								<option {value} lang={value} class="bg-surfaceContainerHigh text-body-lg">
									{name}
								</option>
							{/each}
						</select>
						<Icon type="chevronRight" class="pointer-events-none rotate-90" />
					</label>

					<details>
						<summary
							class="interactable min-h-14 gap-4 rounded-2xl px-3 text-title-lg -outline-offset-2"
							{@attach ripple()}
						>
							<Icon type="lockCheck" class="text-primary" />
							{m.aboutPrivacy()}
							<Icon type="chevronRight" class="chevron ml-auto" />
						</summary>
						<dl class="details flex flex-col gap-4 py-3 pr-3 pl-13">
							{#each details as { title, text } (title)}
								<div>
									<dt class="text-title-sm">{title}</dt>
									<dd class="mt-1 text-body-md text-onSurfaceVariant">{text}</dd>
								</div>
							{/each}
						</dl>
					</details>
				</div>
			</div>

			<div class="mt-8 flex items-center justify-between gap-4">
				<span class="text-body-md text-primary">{m.welcomeEyebrow()}</span>
				<Button class="h-12! shrink-0 px-7!" onclick={enterApp}>{m.welcomeEnter()}</Button>
			</div>
		</div>
	</dialog>
{/if}

<style lang="postcss">
	@reference '../../app.css';

	.content {
		padding-top: calc(var(--safe-area-inset-top) + --spacing(8));
		padding-bottom: calc(var(--safe-area-max-inset-bottom) + --spacing(6));
	}

	.shapes svg {
		position: absolute;
		max-width: none;
		overflow: visible;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5px;

		& > * {
			vector-effect: non-scaling-stroke;
		}
	}

	/* The details are long enough to reach them. */
	.shapes {
		transition: opacity 300ms var(--ease-effects);

		&:has(+ .content details[open]) {
			opacity: 0.25;
		}
	}

	/* Both are cut off by the edges of the display, and turn into place once. */
	.wavy {
		--size: max(70vmin, --spacing(70));
		width: var(--size);
		top: calc(var(--size) * -0.42);
		right: calc(var(--size) * -0.08);
		animation: turn-in 1200ms var(--ease-standardDecelerate) backwards;
	}

	/* So large that its edge passes above the text, which lies within it. */
	.round {
		--size: 227vw;
		width: var(--size);
		top: 26%;
		left: calc(var(--size) * -0.48);
		opacity: 0.8;
		animation: turn-in 1200ms 100ms var(--ease-standardDecelerate) backwards;
	}

	@media (height < 40rem) {
		.wavy {
			top: calc(var(--size) * -0.6);
		}

		.round {
			top: 3%;
		}
	}

	@media (height < 30rem) {
		.round {
			top: -20%;
		}
	}

	@keyframes turn-in {
		from {
			opacity: 0;
			transform: rotate(-40deg) scale(0.9);
		}
	}

	.language:has(select:focus-visible) {
		outline: --spacing(0.5) solid var(--color-onSurface);
		outline-offset: calc(--spacing(0.5) * -1);
	}

	select:focus-visible {
		outline: none;
	}

	summary {
		list-style: none;

		&::-webkit-details-marker {
			display: none;
		}
	}

	details :global(.chevron) {
		rotate: 90deg;
		transition: rotate 300ms var(--ease-spatialFast);
	}

	details[open] > summary :global(.chevron) {
		rotate: 270deg;
	}

	details[open] > .details {
		animation: fade-in 200ms var(--ease-effects);
	}
</style>
