import type { IconProps } from "./icon-props"
import { ResourceTile } from "./resource-tile"

export function GrainIcon({ className, size }: IconProps) {
	return (
		<ResourceTile resource="grain" className={className} size={size}>
			<path d="M12 4 Q15 12 12 18 Q9 12 12 4" fill="#d4aa18" />
			<path d="M7 10 Q9 16 7 20 Q5 14 7 10" fill="#e6b422" />
			<path d="M17 10 Q19 16 17 20 Q15 14 17 10" fill="#e6b422" />
		</ResourceTile>
	)
}
