import { spawnSync } from 'node:child_process'

// The installed apps open the start page themselves, there is no server that would serve
// another file for unknown addresses.
const { status, error } = spawnSync('pnpm', ['build'], {
	stdio: 'inherit',
	shell: process.platform === 'win32',
	env: { ...process.env, PUBLIC_FALLBACK_PAGE: '/index.html', IS_INSTALLED_APP: 'true' },
})
if (error) {
	throw error
}

process.exit(status ?? 1)
