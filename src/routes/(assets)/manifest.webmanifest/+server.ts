import { APP_DESCRIPTION_EN, APP_NAME_EN, APP_NAME_SHORT_EN } from '#lib/app-metadata.ts'
import { THEME_PALLETTE_DARK } from '#lib/server/theme-colors.ts'

export const prerender = true

const manifest = {
	short_name: APP_NAME_SHORT_EN,
	name: APP_NAME_EN,
	// The app was installed under this address, another id would make it a different app.
	id: '/library/tracks/',
	start_url: './home/',
	scope: './',
	theme_color: THEME_PALLETTE_DARK.surface,
	background_color: THEME_PALLETTE_DARK.surface,
	display: 'standalone',
	orientation: 'any',
	description: APP_DESCRIPTION_EN,
	icons: [
		{
			src: '/icons/adi-music-192.png',
			sizes: '192x192',
			type: 'image/png',
			purpose: 'any',
		},
		{
			src: '/icons/adi-music-512.png',
			sizes: '512x512',
			type: 'image/png',
			purpose: 'any maskable',
		},
		{
			src: '/icons/adi-music.svg',
			type: 'image/svg+xml',
			sizes: 'any',
			purpose: 'any',
		},
	],
}

export const GET = () =>
	new Response(JSON.stringify(manifest), {
		headers: {
			'Content-Type': 'application/manifest+json',
		},
	})
