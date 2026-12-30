import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Starts the packages of `pnpm tauri:build` on a virtual display. A package can be built
// without errors and still miss a library or a file, which only shows when it is started.

const STARTUP_TIMEOUT_MS = 60_000
const POLL_INTERVAL_MS = 500
/** Published by the app itself once its window was created, see `native_media.rs`. */
const MEDIA_CONTROLS_NAME = 'org.mpris.MediaPlayer2.adi_music'
/** Renders the page, exists only if WebKitGTK found its helpers. Linux keeps 15 characters. */
const WEB_PROCESS_NAME = 'WebKitWebProces'

const bundleRoot = resolve('src-tauri/target/release/bundle')

const run = (command, args) => {
	const result = spawnSync(command, args, { encoding: 'utf8' })
	if (result.error) {
		throw result.error
	}
	if (result.status !== 0) {
		throw new Error(`${command} ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`)
	}

	return result.stdout
}

const findPackage = (folder, extension) => {
	const directory = join(bundleRoot, folder)
	const file = readdirSync(directory).find((name) => name.endsWith(extension))
	if (!file) {
		throw new Error(`No ${extension} package was found in ${directory}`)
	}

	return join(directory, file)
}

/** Runs in a session bus of its own, so another running app cannot answer instead. */
const PROBE = `
"$1" & app=$!
tries=$2
while [ "$tries" -gt 0 ]; do
	kill -0 "$app" 2>/dev/null || { echo "The app quit." >&2; exit 1; }
	names=$(dbus-send --session --print-reply --dest=org.freedesktop.DBus / org.freedesktop.DBus.ListNames)
	if echo "$names" | grep -q "${MEDIA_CONTROLS_NAME}" && pgrep -x "${WEB_PROCESS_NAME}" >/dev/null; then
		sleep 3
		kill -0 "$app" 2>/dev/null || { echo "The app quit after it started." >&2; exit 1; }
		kill "$app"
		exit 0
	fi
	tries=$((tries - 1))
	sleep ${POLL_INTERVAL_MS / 1000}
done
echo "The app did not start in time." >&2
kill "$app"
exit 1
`

const checkStart = async (name, executable) => {
	const home = mkdtempSync(join(tmpdir(), 'adi-music-start-'))
	const child = spawn(
		'xvfb-run',
		[
			...['-a', 'dbus-run-session', '--', 'bash', '-c', PROBE, 'probe'],
			...[executable, String(STARTUP_TIMEOUT_MS / POLL_INTERVAL_MS)],
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				HOME: home,
				// Hosted runners have no FUSE, which mounting an AppImage needs.
				APPIMAGE_EXTRACT_AND_RUN: '1',
			},
		},
	)
	const status = await new Promise((resolveStatus, reject) => {
		child.on('error', reject)
		child.on('exit', resolveStatus)
	})
	rmSync(home, { recursive: true, force: true, maxRetries: 5 })
	if (status !== 0) {
		throw new Error(`${name} does not start.`)
	}
	console.info(`${name} starts.`)
}

const deb = findPackage('deb', '.deb')
const appImage = findPackage('appimage', '.AppImage')

console.info(run('dpkg-deb', ['--info', deb]))
const extracted = mkdtempSync(join(tmpdir(), 'adi-music-deb-'))
try {
	run('dpkg-deb', ['--extract', deb, extracted])
	run('desktop-file-validate', [join(extracted, 'usr/share/applications/Adi Music.desktop')])
	await checkStart('The .deb package', join(extracted, 'usr/bin/adi-music'))
} finally {
	rmSync(extracted, { recursive: true, force: true })
}
await checkStart('The AppImage', appImage)
