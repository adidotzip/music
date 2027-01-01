<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import TextField from '#lib/components/TextField.svelte'
	import { resetProviderHealth } from '#lib/discovery/lyrics/health.ts'
	import {
		getSpicyLyricsKeyStatus,
		removeSpicyLyricsKey,
		type SpicyLyricsKeyError,
		type SpicyLyricsKeyStatus,
		saveSpicyLyricsKey,
	} from '#lib/platform/spicy-lyrics-key.ts'
	import SettingsListItem from './SettingsListItem.svelte'
	import SettingsSection from './SettingsSection.svelte'

	const SNACKBAR_ID = 'spicy-lyrics-key'
	const PROVIDER_ID = 'spicy-lyrics'

	let status = $state.raw<SpicyLyricsKeyStatus | undefined>()
	let key = $state('')
	let isBusy = $state(false)

	const description = $derived.by(() => {
		if (status?.state === 'invalid') {
			return m.settingsSpicyLyricsKeyInvalid()
		}

		if (status?.state !== 'valid') {
			return m.settingsSpicyLyricsKeyDescription()
		}

		return status.isPersistent ? m.settingsSpicyLyricsKeySaved() : m.settingsSpicyLyricsKeySession()
	})

	const getErrorMessage = (error: unknown): string => {
		const messages: Record<SpicyLyricsKeyError, () => string> = {
			invalid_format: m.settingsSpicyLyricsKeyRejected,
			rejected: m.settingsSpicyLyricsKeyRejected,
			rate_limited: m.settingsSpicyLyricsKeyUnavailable,
			unavailable: m.settingsSpicyLyricsKeyUnavailable,
		}

		return (messages[error as SpicyLyricsKeyError] ?? m.settingsSpicyLyricsKeyUnavailable)()
	}

	const save = async (event: SubmitEvent) => {
		event.preventDefault()
		if (isBusy || !key.trim()) {
			return
		}

		isBusy = true
		try {
			status = await saveSpicyLyricsKey(key)
			key = ''
			resetProviderHealth(PROVIDER_ID)
			snackbar({ id: SNACKBAR_ID, message: description })
		} catch (error) {
			snackbar({ id: SNACKBAR_ID, message: getErrorMessage(error) })
		} finally {
			isBusy = false
		}
	}

	const remove = async () => {
		isBusy = true
		try {
			await removeSpicyLyricsKey()
			status = await getSpicyLyricsKeyStatus()
		} catch (error) {
			snackbar.unexpectedError(error)
		} finally {
			isBusy = false
		}
	}

	$effect(() => {
		getSpicyLyricsKeyStatus().then(
			(current) => {
				status = current
			},
			(error: unknown) => console.error('Failed to read the status of the key', error),
		)
	})
</script>

<SettingsSection title={m.playerLyrics()}>
	<SettingsListItem title={m.settingsSpicyLyricsKey()} {description}>
		{#if status && status.state !== 'missing'}
			<Button kind="toned" disabled={isBusy} onclick={remove}>
				{m.settingsSpicyLyricsKeyRemove()}
			</Button>
		{/if}
	</SettingsListItem>
	<form class="flex items-start gap-2 px-4 pb-4" autocomplete="off" onsubmit={save}>
		<TextField
			bind:value={key}
			name="spicy-lyrics-key"
			type="password"
			placeholder={m.settingsSpicyLyricsKey()}
			maxLength={256}
			class="grow"
		/>
		<Button type="submit" kind="toned" class="my-2" disabled={isBusy || !key.trim()}>
			{m.settingsSpicyLyricsKeySave()}
		</Button>
	</form>
</SettingsSection>
