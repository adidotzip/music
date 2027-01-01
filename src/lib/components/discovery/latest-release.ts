import type { ArtistProfile } from '#lib/discovery/catalog.ts'
import type { InnerTubeRelease } from '#lib/discovery/innertube.ts'

/**
 * Only years are known. The source lists the newest first, so within a year the first one
 * counts, and singles before albums because they come out more often.
 */
export const getLatestRelease = ({
	albums,
	singles,
}: Pick<ArtistProfile, 'albums' | 'singles'>): InnerTubeRelease | undefined => {
	let latest: InnerTubeRelease | undefined
	for (const release of [...singles.items, ...albums.items]) {
		if (Number(release.year) > Number(latest?.year ?? 0)) {
			latest = release
		}
	}

	return latest
}
