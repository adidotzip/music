<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import { type ArtistProfile, getAlbumDetails } from '#lib/discovery/catalog.ts'
	import { getAlbumHref } from './catalog-navigation.ts'
	import { getLatestRelease } from './latest-release.ts'
	import { getReleaseKindLabel } from './release-label.ts'
	import SongArtwork from './SongArtwork.svelte'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		profile: ArtistProfile
		store: SongsController
	}

	const { profile, store }: Props = $props()

	const headingId = $props.id()
	const release = $derived(getLatestRelease(profile))
	let isLoading = $state(false)

	const play = async () => {
		if (!release || isLoading) {
			return
		}

		isLoading = true
		try {
			const { songs } = await getAlbumDetails(release.id)
			await store.playList(songs, 0, { type: 'album', name: release.title })
		} catch (error) {
			console.warn('Failed to load the latest release of an artist', error)
			snackbar({ id: 'latest-release', message: m.catalogLoadError() })
		} finally {
			isLoading = false
		}
	}
</script>

{#if release}
	<section data-part="latest-release" class="flex flex-col gap-3" aria-labelledby={headingId}>
		<h2 id={headingId} class="text-title-lg font-semibold text-onSurface">
			{m.artistLatestRelease()}
		</h2>

		<!-- The link covers the card, the button lies on top of it. -->
		<div class="relative isolate flex max-w-140 gap-4 rounded-3xl bg-surfaceContainer p-4">
			<div class="size-32 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHighest">
				<SongArtwork src={release.thumbnail} iconClass="size-12" />
			</div>
			<div class="flex min-w-0 grow flex-col">
				<h3 class="line-clamp-2 text-title-lg font-semibold break-words text-onSurface">
					{release.title}
				</h3>
				<p class="text-body-md text-onSurfaceVariant">
					{[getReleaseKindLabel(release.kind), release.year].join(' · ')}
				</p>
			</div>
			<a
				href={getAlbumHref(release.id)}
				aria-label={release.title}
				class="interactable absolute! inset-0 rounded-3xl"
				{@attach ripple()}
			></a>
			<Button class="absolute! right-4 bottom-4 z-1" disabled={isLoading} onclick={play}>
				<Icon type="play" />
				{m.play()}
			</Button>
		</div>
	</section>
{/if}
