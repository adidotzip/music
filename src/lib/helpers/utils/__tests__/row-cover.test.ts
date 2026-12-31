import { expect, it } from 'vitest'
import { getRowCoverUrl } from '../youtube-image.ts'

it('asks the hosts of covers for a size that suits a row', () => {
	expect(getRowCoverUrl('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj')).toBe(
		'https://lh3.googleusercontent.com/abc=w120-h120-l90-rj',
	)
	expect(getRowCoverUrl('https://is1-ssl.mzstatic.com/image/thumb/a.jpg/600x600bb.jpg')).toBe(
		'https://is1-ssl.mzstatic.com/image/thumb/a.jpg/120x120bb.jpg',
	)
})

it('leaves other urls alone', () => {
	expect(getRowCoverUrl('https://i.ytimg.com/vi/abc/hq720.jpg')).toBe(
		'https://i.ytimg.com/vi/abc/hq720.jpg',
	)
	expect(getRowCoverUrl(undefined)).toBeUndefined()
	expect(getRowCoverUrl('')).toBe('')
})
