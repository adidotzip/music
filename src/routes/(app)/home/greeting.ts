const MORNING_START = 5
const AFTERNOON_START = 12
const EVENING_START = 18

export const getGreeting = (hour: number): string => {
	if (hour >= EVENING_START || hour < MORNING_START) {
		return m.homeGreetingEvening()
	}

	return hour < AFTERNOON_START ? m.homeGreetingMorning() : m.homeGreetingAfternoon()
}
