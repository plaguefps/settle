import type { IconProps } from "./icon-props"
import { ResourceTile } from "./resource-tile"

export function WoolIcon({ className, size }: IconProps) {
	return (
		<ResourceTile resource="wool" className={className} size={size}>
			<ellipse cx="12" cy="13" rx="8" ry="6" fill="#f5f5f0" />
			<ellipse cx="9" cy="11" rx="4" ry="4" fill="#fff" />
			<ellipse cx="15" cy="11" rx="4" ry="4" fill="#fff" />
		</ResourceTile>
	)
}
