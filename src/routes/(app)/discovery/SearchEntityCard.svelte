<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import Button from '#lib/components/Button.svelte'
	import {
		getAlbumHref,
		getArtistHref,
		getPlaylistHref,
	} from '#lib/components/discovery/catalog-navigation.ts'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import { importPlaylistWithFeedback } from '#lib/components/discovery/save-collection.ts'
	import Icon from '#lib/components/icon/Icon.svelte'
	import type {
		InnerTubeEntitySearchKind,
		InnerTubeSearchEntity,
	} from '#lib/discovery/innertube.ts'
	import { formatProgress, playlistImports } from '#lib/discovery/playlist-imports.svelte.ts'

	interface Props {
		entity: InnerTubeSearchEntity
		kind: InnerTubeEntitySearchKind
	}

	const { entity, kind }: Props = $props()

	const progress = $derived(playlistImports.getProgress(entity.id))
</script>

{#if kind === 'playlists'}
	<article class="flex min-w-0 items-center gap-2 rounded-2xl bg-surfaceContainerLow pr-3">
		<a
			href={getPlaylistHref(entity.id)}
			class="interactable flex min-w-0 grow items-center gap-4 rounded-2xl p-3"
			{@attach ripple()}
		>
			<div class="size-16 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHighest">
				{#if entity.thumbnail}
					<img
						src={entity.thumbnail}
						alt=""
						loading="lazy"
						decoding="async"
						class="size-full object-cover"
					>
				{:else}
					<div class="flex size-full items-center justify-center text-onSurfaceVariant">
						<Icon type="playlist" />
					</div>
				{/if}
			</div>
			<div class="min-w-0">
				<h3 class="truncate text-title-sm text-onSurface">{entity.title}</h3>
				{#if entity.subtitle}
					<p class="truncate text-body-sm text-onSurfaceVariant">{entity.subtitle}</p>
				{/if}
			</div>
		</a>
		<Button
			kind="toned"
			class="shrink-0"
			disabled={progress !== undefined}
			onclick={() => void importPlaylistWithFeedback(entity.id)}
		>
			{progress ? formatProgress(progress) : m.discoveryImportPlaylist()}
		</Button>
	</article>
{:else}
	<MediaCard
		title={entity.title}
		subtitle={entity.subtitle}
		image={entity.thumbnail}
		fallbackIcon={kind === 'artists' ? 'person' : 'album'}
		shape={kind === 'artists' ? 'circle' : 'cover'}
		href={kind === 'artists' ? getArtistHref(entity.id) : getAlbumHref(entity.id)}
	/>
{/if}
