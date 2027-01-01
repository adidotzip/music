<script lang="ts">
	import Button from '#lib/components/Button.svelte'

	interface Props {
		href: string
		/** Title of the section, several links on the page would otherwise sound the same. */
		section: string
	}

	const { href, section }: Props = $props()
</script>

<Button as="a" kind="flat" {href} ariaLabel={`${m.homeShowAll()}: ${section}`} class="shrink-0">
	{m.homeShowAll()}
</Button>
