import { spawnSync } from 'node:child_process'

const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const result = spawnSync(command, ['dlx', '@tauri-apps/cli', 'build'], {
	stdio: 'inherit',
	env: {
		...process.env,
		PUBLIC_FALLBACK_PAGE: '/index.html',
	},
})

if (result.error) throw result.error
process.exit(result.status ?? 1)
