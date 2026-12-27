<script lang="ts">
	import { onMount } from 'svelte'
	import { fade, fly } from 'svelte/transition'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'

	const STORAGE_KEY = 'adi-music-welcome-v1'

	let isVisible = $state(false)

	onMount(() => {
		try {
			const hasSeenWelcome = localStorage.getItem(STORAGE_KEY) === 'accepted'
			const hasExistingAppData = Object.keys(localStorage).some((key) =>
				key.startsWith('snaeplayer-'),
			)

			if (!(hasSeenWelcome || hasExistingAppData)) {
				isVisible = true
			} else if (hasExistingAppData) {
				localStorage.setItem(STORAGE_KEY, 'accepted')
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
</script>

{#if isVisible}
	<div
		class="welcome-backdrop fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-scrim/55 px-4 py-8 backdrop-blur-md"
		role="presentation"
		transition:fade={{ duration: 260 }}
	>
		<section
			class="welcome-card relative w-full max-w-lg overflow-hidden rounded-4xl border border-outlineVariant/30 bg-surfaceContainerLow p-6 shadow-2xl sm:p-8"
			role="dialog"
			aria-modal="true"
			aria-labelledby="welcome-title"
			aria-describedby="welcome-description"
			transition:fl¶»§q«^