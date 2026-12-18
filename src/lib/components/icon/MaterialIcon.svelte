<script lang="ts">
	const {
		name,
		class: className = '',
		size = 24,
		fill = 0,
		weight = 400
	}: {
		name: string
		class?: string
		size?: number
		fill?: 0 | 1
		weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700
	} = $props()
</script>

<span
	class={['material-symbols-rounded inline-flex shrink-0 select-none items-center justify-center leading-none', className]}
	style:font-size={`${size}px`}
	style:font-weight={weight}
	style:font-variation-settings={`'FILL' ${fill}, 'wght' ${weight}, 'GRAD' 0, 'opsz' ${size}`}
	aria-hidden="true"
>{name}</span>
