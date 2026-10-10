import { type IconProps } from "./icon-props"
import { RobberIcon } from "./robber-icon"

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
