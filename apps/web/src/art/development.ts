import type { DevelopmentCard } from "@settle/game-engine"
import knight from "./knight.svg"
import monopoly from "./monopoly.svg"
import roadBuilding from "./road-building.svg"
import victoryPoint from "./victory-point.svg"
import yearOfPlenty from "./year-of-plenty.svg"

/** Each development card as a scene that fills its face. What matters stands in the upper three quarters. */
export const developmentPictures = {
	knight,
	"road-building": roadBuilding,
	"year-of-plenty": yearOfPlenty,
	monopoly,
	"victory-point": victoryPoint,
} as const satisfies Record<DevelopmentCard, string>
