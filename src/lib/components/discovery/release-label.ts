import type { InnerTubeReleaseKind } from '#lib/discovery/innertube.ts'

export const getReleaseKindLabel = (kind: InnerTubeReleaseKind): string => {
	const labels = { album: m.album, single: m.releaseSingle, ep: m.releaseEp } as const

	return labels[kind]()
}
