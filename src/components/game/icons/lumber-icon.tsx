import type { IconProps } from "./icon-props"
import { ResourceTile } from "./resource-tile"

export function LumberIcon({ className, size }: IconProps) {
	return (
		<ResourceTile resource="lumber" className={className} size={size}>
			<path d="M12 5 L8 17 L12 14 L16 17 Z" fill="#0d4d28" />
			<path d="M12 5 L10 13 L12 11 L14 13 Z" fill="#2d8a4e" />
			<rect x="11" y="13" width="2" height="6" fill="#5c3d1e" />
		</ResourceTile>
	)
}
