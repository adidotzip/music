import { asHttpsUrl, asObject, asString } from './read-json.ts'
import type { LyricsAttribution, LyricsContributor } from './types.ts'

/** Undefined without a name, a contributor must never be made up. */
const readContributor = (value: unknown): LyricsContributor | undefined => {
	const person = asObject(value)
	const name = asString(person.username)
	if (!name) {
		return undefined
	}

	return {
		id: asString(person.id),
		name,
		avatarUrl: asHttpsUrl(person.avatar),
		profileUrl: asHttpsUrl(person.url),
		...(typeof person.hasProfileBanner === 'boolean'
			? { hasProfileBanner: person.hasProfileBanner }
			: {}),
	}
}

export const createAttribution = (
	uploader: LyricsContributor | undefined,
	maker?: LyricsContributor,
): LyricsAttribution | undefined => (uploader || maker ? { uploader, maker } : undefined)

/** Reads `UploadAttribution` of Spicy Lyrics, which Adi Lyrics passes on in the same form. */
export const readUploadAttribution = (value: unknown): LyricsAttribution | undefined => {
	const attribution = asObject(value)

	return createAttribution(
		readContributor(attribution.Uploader),
		readContributor(attribution.Maker),
	)
}
