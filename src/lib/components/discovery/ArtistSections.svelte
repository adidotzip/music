<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import { type ArtistProfile, getPlaylistPreview } from '#lib/discovery/catalog.ts'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'
	import { getArtistHref } from './catalog-navigation.ts'
	import LatestRelease from './LatestRelease.svelte'
	import MediaCard from './MediaCard.svelte'
	import MediaShelf from './MediaShelf.svelte'
	import ReleaseShelf from './ReleaseShelf.svelte'
	import SongList from './SongList.svelte'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		profile: ArtistProfile
		/** All songs that are shown, including the ones loaded later. */
		songs: readonly DiscoverySong[]
		store: SongsController
		onsongsload: (songs: DiscoverySong[]) => void
	}

	const { profile, songs, store, onsongsload }: Props = $props()

	const COLLAPSED_SONGS = 5

	const headingId = $props.id()
	let isExpanded = $state(false)
	let isLoading = $state(false)

	const origin: QueueOrigin = $derived({ type: 'artist', name: profile.name })
	const shownSongs = $derived(isExpanded ? songs : songs.slice(0, COLLAPSED_SONGS))
	const hasMore = $derived(
		songs.length > COLLAPSED_SONGS || (Boolean(profile.songsPlaylistId) && songs === profile.songs),
	)

	const toggleSongs = async () => {
		if (isExpanded || !profile.songsPlaylistId || songs !== profile.songs) {
			isExpanded = !isExpanded

			return
		}

		isLoading = true
		try {
			const { songs: allSongs } = await getPlaylistPreview(profile.songsPlaylistId)
			if (allSongs.length > songs.length) {
				onsongsload(allSongs)
			}
		} catch (error) {
			// The songs that are already known can still be shown.
			console.warn('Failed to load all songs of an artist', error)
		} finally {
			isLoading = false
			isExpanded = true
		}
	}
</script>

<LatestRelease {profile} {store} />

{#if songs.length > 0}
	<section class="flex flex-col gap-2" aria-labelledby={headingId}>
		<div class="flex min-h-11 items-center gap-2">
			<h2 id={headingId} class="grow text-title-lg font-semibold text-onSurface">
				{m.artistPopularSongs()}
			</h2>
			{#if hasMore}
				<Button kind="flat" disabled={isLoading} onclick={toggleSongs}>
					{isExpanded ? m.showLess() : m.showAll()}
				</Button>
			{/if}
		</div>
		<SongList
			songs={shownSongs}
			{store}
			onplay={(index) => void store.playList(songs, index, origin)}
		/>
	</section>
{/if}

<ReleaseShelf title={m.albums()} shelf={profile.albums} />
<ReleaseShelf title={m.artistSingles()} shelf={profile.singles} />

{#if profile.related.length > 0}
	<MediaShelf
		title={m.artistRelated()}
		items={profile.related}
		key={(artist) => artist.id}
		shape="circle"
	>
		{#snippet item(artist)}
			<MediaCard
				title={artist.title}
				subtitle={artist.subtitle}
				image={artist.thumbnail}
				fallbackIcon="person"
				shape="circle"
				href={getArtistHref(artist.id)}
			/>
		{/snippet}
	</MediaShelf>
{/if}
