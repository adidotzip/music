import type { HomeMix } from '#lib/discovery/recommendations/home.ts'
import firstCover from './mix-covers/daily-mix-1.webp'
import secondCover from './mix-covers/daily-mix-2.webp'
import thirdCover from './mix-covers/daily-mix-3.webp'

/** Each shows the number of its mix. */
const COVERS = [firstCover, secondCover, thirdCover]

/** A mix without a cover of its own shows the one of its first song. */
export const getMixCover = ({ number, songs }: HomeMix): string =>
	COVERS[number - 1] ?? songs[0]?.artwork ?? ''
