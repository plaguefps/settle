import type { IconProps } from "./icon-props"
import { ResourceTile } from "./resource-tile"

export function BrickIcon({ className, size }: IconProps) {
	return (
		<ResourceTile resource="brick" className={className} size={size}>
			<rect x="4" y="6" width="7" height="4" rx="1" fill="#8b3a18" />
			<rect x="13" y="6" width="7" height="4" rx="1" fill="#a84820" />
			<rect x="4" y="12" width="7" height="4" rx="1" fill="#a84820" />
			<rect x="13" y="12" width="7" height="4" rx="1" fill="#8b3a18" />
			<rect x="8" y="18" width="8" height="4" rx="1" fill="#6b2e12" />
		</ResourceTile>
	)
}
