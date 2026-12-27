import { afterEach, describe, expect, it } from 'vitest'
import {
	argbFromHex,
	getThemePaletteRgbEntries,
	PALETTE_TOKENS_KEYS,
	type PaletteToken,
	updateThemeCssVariables,
} from '#lib/theme.ts'

const TEXT_PAIRS = [
	['onPrimary', 'primary'],
	['onSecondary', 'secondary'],
	['onTertiary', 'tertiary'],
	['onError', 'error'],

	['onPrimaryContainer', 'primaryContainer'],
	['onSecondaryContainer', 'secondaryContainer'],
	['onTertiaryContainer', 'tertiaryContainer'],
	['onErrorContainer', 'errorContainer'],

	['onSurface', 'surface'],
	['onSurfaceVariant', 'surfaceVariant'],

	['inverseOnSurface', 'inverseSurface'],
] as const satisfies readonly (readonly [PaletteToken, PaletteToken])[]

/**
 * Small but deliberately varied set:
 *
 * - gamut extremes
 * - neutral colors
 * - low/high luminance
 * - realistic theme seeds
 */
const SNAPSHOT_SEEDS = [
	'#000000',
	'#ffffff',
	'#808080',

	'#ff0000',
	'#00ff00',
	'#0000ff',

	'#00ffff',
	'#ff00ff',
	'#ffff00',

	'#cc9724',
	'#6750a4',
	'#0b57d0',
	'#ff6d00',
] as const

type ThemePalette = Record<PaletteToken, string>

const toPalette = (entries: ReturnType<typeof getThemePaletteRgbEntries>): ThemePalette =>
	Object.fromEntries(entries) as ThemePalette

const PALETTES = SNAPSHOT_SEEDS.map((seed) => {
	const argb = argbFromHex(seed)

	return {
		seed,
		light: toPalette(getThemePaletteRgbEntries(argb)),
		dark: toPalette(getThemePaletteRgbEntries(argb)),
	}
})

function luminance(hex: string): number {
	const [r = 0, g = 0, b = ¶»§q«^