import type { Locale } from '#i18n/runtime'

/** Each in its own language, so that listeners find theirs whatever the app is set to. */
export const LANGUAGES: readonly { value: Locale; name: string }[] = [
	{ value: 'en', name: 'English' },
	{ value: 'lt', name: 'Lietuvių' },
	{ value: 'de', name: 'Deutsch' },
	{ value: 'fr', name: 'Français' },
	{ value: 'es', name: 'Español' },
	{ value: 'hi', name: 'हिन्दी' },
	{ value: 'ja', name: '日本語' },
	{ value: 'zh-CN', name: '简体中文' },
	{ value: 'zh-TW', name: '繁體中文' },
]
