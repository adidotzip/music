const LOW_END_PROCESSORS = 2
const LOW_END_MEMORY_GB = 2

/** A rough guess, browsers without `deviceMemory` only reveal the number of processors. */
export const isLowEndDevice = (): boolean => {
	if (typeof navigator === 'undefined') {
		return false
	}

	const { hardwareConcurrency, deviceMemory } = navigator as Navigator & {
		deviceMemory?: number
	}

	return (
		(hardwareConcurrency > 0 && hardwareConcurrency <= LOW_END_PROCESSORS) ||
		(deviceMemory !== undefined && deviceMemory <= LOW_END_MEMORY_GB)
	)
}
