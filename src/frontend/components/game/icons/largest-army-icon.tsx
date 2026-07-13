import { type IconProps } from "./icon-props"
import { KnightIcon } from "./knight-icon"

/** Largest-army indicator — uses the knight SVG. */
export function LargestArmyIcon({ className, size }: IconProps) {
	return <KnightIcon className={className} size={size} />
}
