import type { DevCardType } from "./types"

/** Dev card info. */
export type DevCardInfo = {
	name: string
	description: string
}

/** Dev card info. */
export const DEV_CARD_INFO: Record<DevCardType, DevCardInfo> = {
	knight: {
		name: "Knight",
		description:
			"Move the robber and steal one resource from a player on that hex. Counts toward Largest Army.",
	},
	road_building: {
		name: "Road Building",
		description: "Build two roads for free.",
	},
	year_of_plenty: {
		name: "Year of Plenty",
		description: "Take any two resources from the bank.",
	},
	monopoly: {
		name: "Monopoly",
		description: "Take all cards of one resource type from every player.",
	},
	victory_point: {
		name: "Victory Point",
		description: "Worth one hidden victory point. Cannot be played.",
	},
}

/** Dev card tooltip. */
export function devCardTooltip(type: DevCardType): string {
	const { name, description } = DEV_CARD_INFO[type]
	return `${name}. ${description}`
}
