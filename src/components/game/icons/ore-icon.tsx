import type { IconProps } from "./icon-props"
import { ResourceTile } from "./resource-tile"

export function OreIcon({ className, size }: IconProps) {
	return (
		<ResourceTile resource="ore" className={className} size={size}>
			<path d="M6 18 L12 6 L18 18 Z" fill="#8b9aab" stroke="#5a6570" strokeWidth="0.8" />
			<path d="M9 16 L12 10 L15 16 Z" fill="#c8d4e0" />
		</ResourceTile>
	)
}
