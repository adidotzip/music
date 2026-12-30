<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import type { ArtistProfile } from '#lib/discovery/catalog.ts'
	import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'
	import { getAlbumHref, getArtistHref } from './catalog-navigation.ts'
	import MediaCard from './MediaCard.svelte'
	import SongArtwork from './SongArtwork.svelte'
	import SongList from './SongList.svelte'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		profile: ArtistProfile
		store: SongsController
	}

	const { profile, store }: Props = $props()

	const SHOWN_SONGS = 3
	const SHOWN_RELEASES = 6

	const href = $derived(getArtistHref(profile.id))
	const origin: QueueOrigin = $derived({ type: 'artist', name: profile.name })
	const songs = $derived(profile.songs)
	const releases = $derived(
		[...profile.albums.items.slice(0, SHOWN_RELEASES / 2), ...profile.singles.items].slice(
			0,
			SHOWN_RELEASES,
		),
	)
	const facts = $derived(
		[
			m.artist(),
			profile.monthlyListeners ??
				(profile.subscribers && m.artistSubscribers({ count: profile.subscribers })),
		].filter(Boolean),
	)
</script>

<article class="@container rounded-3xl bg-surfaceContainerLow p-4" aria-label={profile.name}>
	<div class="flex flex-col gap-6 @3xl:flex-row">
		<div
			class="flex shrink-0 items-center gap-4 @3xl:w-56 @3xl:flex-col @3xl:justify-center @3xl:text-center"
		>
			<a {href} class="interactable shrink-0 rounded-full" aria-label={m.artistOpenProfile()}>
				<div class="size-24 overflow-hidden rounded-full bg-surfaceContainerHighest @3xl:size-36">
					<SongArtwork src={profile.thumbnail} iconClass="size-12" />
				</div>
			</a>
			<div class="flex min-w-0 flex-col gap-3 @3xl:items-center">
				<div class="min-w-0">
					<h3 class="line-clamp-2 text-headline-sm font-semibold break-words text-onSurface">
						{profile.name}
					</h3>
					<p class="text-body-md text-onSurfaceVariant">{facts.join(' · ')}</p>
				</div>
				<div class="flex flex-wrap gap-2 @3xl:justify-center">
					<Button
						kind="filled"
						disabled={songs.length === 0}
						onclick={() => void store.playList(songs, 0, origin)}
					>
						<Icon type="play" />
						{m.play()}
					</Button>
					<Button as="a" kind="toned" {href}>{m.artistOpenProfile()}</Button>
				</div>
			</div>
		</div>

		<div class="flex min-w-0 grow flex-col gap-3">
			{#if songs.length > 0}
				<SongList
					songs={songs.slice(0, SHOWN_SONGS)}
					{store}
					onplay={(index) => void store.playList(songs, index, origin)}
				/>
			{/if}
			{#if releases.length > 0}
				<div class="release-grid grid gap-1 overflow-hidden" role="list" aria-label={m.albums()}>
					{#each releases as release (release.id)}
						<div role="listitem" class="min-w-0">
							<MediaCard
								title={release.title}
								subtitle={release.year ?? undefined}
								image={release.thumbnail}
								fallbackIcon="album"
								href={getAlbumHref(release.id)}
							/>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</article>

<style lang="postcss">
	@reference '../../../app.css';

	/* A single row that shows as many releases as fit. */
	.release-grid {
		grid-template-columns: repeat(auto-fill, minmax(--spacing(28), 1fr));
		grid-template-rows: auto;
		grid-auto-rows: 0;
		row-gap: 0;
	}
</style>
