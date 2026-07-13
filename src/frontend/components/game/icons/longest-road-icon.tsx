import { type IconProps } from "./icon-props"
import { RoadIcon } from "./road-icon"

/** Longest-road indicator — uses the road piece SVG. */
export function LongestRoadIcon({ className, size }: IconProps) {
	return <RoadIcon className={className} size={size} color="currentColor" />
}
