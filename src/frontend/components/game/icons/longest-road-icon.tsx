import { type IconProps } from "./icon-props"
import { RoadIcon } from "./road-icon"

/** Longest-road indicator — uses the road piece SVG. */
export function LongestRoadIcon({
	className,
	size,
	color = "currentColor",
}: IconProps & { color?: string }) {
	return <RoadIcon className={className} size={size} color={color} />
}
