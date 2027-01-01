<script lang="ts">
	import type {
		LyricsAttribution,
		LyricsContributor,
		LyricsSource,
	} from '#lib/discovery/lyrics/types.ts'

	interface Props {
		source: LyricsSource | undefined
		attribution: LyricsAttribution | undefined
	}

	const { source, attribution }: Props = $props()

	const credits = $derived.by(() => {
		const { uploader, maker } = attribution ?? {}
		const isSamePerson =
			uploader && maker && (maker.id ?? maker.name) === (uploader.id ?? uploader.name)

		return [
			maker && { role: m.playerLyricsMadeBy(), person: maker },
			uploader && !isSamePerson && { role: m.playerLyricsUploadedBy(), person: uploader },
		].filter((credit) => Boolean(credit)) as { role: string; person: LyricsContributor }[]
	})

	/** Pictures that could not be loaded, for example because they were changed since. */
	let brokenAvatars = $state.raw<readonly string[]>([])
</script>

{#snippet contributor({ name, avatarUrl }: LyricsContributor)}
	{#if avatarUrl && !brokenAvatars.includes(avatarUrl)}
		<img
			src={avatarUrl}
			alt=""
			class="inline size-4 rounded-full object-cover align-text-bottom"
			decoding="async"
			referrerpolicy="no-referrer"
			onerror={() => {
				brokenAvatars = [...brokenAvatars, avatarUrl]
			}}
		>
	{:else}
		<span
			aria-hidden="true"
			class="inline-flex size-4 items-center justify-center rounded-full bg-onSurface/16 align-text-bottom text-label-sm uppercase"
		>
			{[...name][0]}
		</span>
	{/if}
	{name}
{/snippet}

{#snippet link(url: string | undefined, children: Snippet)}
	{#if url}
		<a
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			class="hover:underline focus-visible:underline"
		>
			{@render children()}
		</a>
	{:else}
		{@render children()}
	{/if}
{/snippet}

{#if source || credits.length > 0}
	<!-- The services ask for complete credits, so long ones continue on another line. -->
	<p
		class={[
			'shrink-0 pt-2 text-center text-label-md text-onSurface/70',
			credits.length > 0 ? 'wrap-anywhere' : 'truncate',
		]}
	>
		{#if source}
			{#snippet sourceName()}
				{m.playerLyricsSource({ source: source.name })}
			{/snippet}
			{@render link(source.url, sourceName)}
		{/if}
		{#each credits as { role, person }, index (role)}
			{index > 0 || source ? ' • ' : ''}{role}
			{#snippet personName()}
				{@render contributor(person)}
			{/snippet}
			{@render link(person.profileUrl, personName)}
		{/each}
	</p>
{/if}
