import { spawnSync } from 'node:child_process'

const result = spawnSync('pnpm', ['dlx', '@tauri-apps/cli', 'build'], {
	stdio: 'inherit',
	shell: process.platform === 'win32',
	env: {
		...process.env,
		PUBLIC_FALLBACK_PAGE: '/index.html',
	},
})

if (result.error) {
	throw result.error
}
process.exit(result.status ?? 1)
