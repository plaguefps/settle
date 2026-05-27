import type { Resource } from "@/game/types"
import type { ReactNode } from "react"
import { darkenHex, lightenHex } from "@/lib/color-utils"
import { RESOURCE_COLORS } from "@/lib/game-theme"
import { iconSize, type IconProps } from "./icon-props"

type ResourceTileProps = IconProps & {
	resource: Resource
	children: ReactNode
}

export function ResourceTile({ resource, children, className, size }: ResourceTileProps) {
	const s = iconSize(size)
	const base = RESOURCE_COLORS[resource]
	const light = lightenHex(base, 0.18)
	const dark = darkenHex(base, 0.12)
	const gradId = `res-tile-${resource}`

	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<defs>
				<linearGradient id={gradId} x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
					<stop offset="0%" stopColor={light} />
					<stop offset="100%" stopColor={dark} />
				</linearGradient>
				<filter id={`${gradId}-shadow`} x="-10%" y="-10%" width="120%" height="120%">
					<feDropShadow dx="0" dy="1" stdDeviation="1" floodColor="#000" floodOpacity="0.3" />
				</filter>
			</defs>
			<rect
				width="24"
				height="24"
				rx="5"
				fill={`url(#${gradId})`}
				stroke="rgba(0,0,0,0.2)"
				strokeWidth="0.8"
				filter={`url(#${gradId}-shadow)`}
			/>
			{children}
		</svg>
	)
}
