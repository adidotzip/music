<script lang="ts" module>
	import Button, { type AllowedButtonElement, type ButtonProps } from './Button.svelte'
	import Icon, { type IconType } from './icon/Icon.svelte'

	interface IconButtonProps<As extends AllowedButtonElement> extends ButtonProps<As> {
		tooltip: string
		icon?: IconType
		children?: Snippet
	}
</script>

<script lang="ts" generics="As extends AllowedButtonElement = 'button'">
	const { icon, children, ...rest }: IconButtonProps<As> = $props()
</script>

<Button
	ariaLabel={rest.tooltip}
	{...rest}
	kind="blank"
	class={[
		'icon-button flex size-11 shrink-0 items-center justify-center rounded-full',
		rest.class,
		rest.disabled && 'opacity-54',
	]}
>
	{#if children}
		{@render children()}
	{:else if icon}
		<Icon type={icon} />
	{/if}
</Button>

<style lang="postcss">
	@reference '../../app.css';

	/* Callers turn some icons around. */
	:global(.icon-button) {
		transition:
			scale 383ms var(--ease-spatialFast),
			rotate 383ms var(--ease-spatialFast),
			background-color 150ms var(--ease-effects),
			opacity 150ms var(--ease-effects),
			outline-width 150ms linear;
	}

	:global(.icon-button:active:not([disabled])) {
		scale: 0.88;
	}
</style>
