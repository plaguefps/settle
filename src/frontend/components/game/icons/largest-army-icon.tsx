import { type IconProps } from "./icon-props"
import { RobberIcon } from "./robber-icon"

/** Largest-army indicator — robber silhouette, optionally tinted to seat color. */
export function LargestArmyIcon({ className, size, color }: IconProps & { color?: string }) {
	return (
		<RobberIcon
			className={className}
			size={size}
			color={color}
			variant={color ? undefined : "gray"}
		/>
	)
}
