<script lang="ts">
	import { goto } from '$app/navigation'
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import { ButtonGroup, Button as NophButton } from 'noph-ui'
	import { fade } from 'svelte/transition'
	import { page } from '$app/state'
	import BackButton from '#lib/components/BackButton.svelte'
	import Button from '#lib/components/Button.svelte'
	import Header from '#lib/components/Header.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import ListDetailsLayout from '#lib/components/ListDetailsLayout.svelte'
	import PlayerDiscoveryActions from '#lib/components/player/buttons/PlayerDiscoveryActions.svelte'
	import PlayerFavoriteButton from '#lib/components/player/buttons/PlayerFavoriteButton.svelte'
	import LyricsSection from '#lib/components/player/LyricsSection.svelte'
	import MainControls from '#lib/components/player/MainControls.svelte'
	import PlayerArtwork from '#lib/components/player/PlayerArtwork.svelte'
	import PlayerBackground from '#lib/components/player/PlayerBackground.svelte'
	import Timeline from '#lib/components/player/Timeline.svelte'
	import ScrollContainer from '#lib/components/ScrollContainer.svelte'
	import Slider from '#lib/components/Slider.svelte'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.js'
	import { formatArtists, getItemLanguage } from '#lib/helpers/utils/text.ts'¶»§q«^