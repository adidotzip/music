/** Access to responses whose fields may be missing or of another type than documented. */
export type JsonObject = Record<string, unknown>

export const asObject = (value: unknown): JsonObject =>
	typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as JsonObject)
		: {}

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** Undefined for empty text. */
export const asString = (value: unknown): string | undefined =>
	typeof value === 'string' && value.trim() ? value.trim() : undefined

export const asNumber = (value: unknown): number | undefined =>
	typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** Only links that are safe to open or load. */
export const asHttpsUrl = (value: unknown): string | undefined => {
	const url = asString(value)

	return url && URL.parse(url)?.protocol === 'https:' ? url : undefined
}
