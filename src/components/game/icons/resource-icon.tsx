import type { ComponentType } from "react"
import type { Resource } from "@/game/types"
import { BrickIcon } from "./brick-icon"
import { GrainIcon } from "./grain-icon"
import { LumberIcon } from "./lumber-icon"
import { OreIcon } from "./ore-icon"
import { WoolIcon } from "./wool-icon"
import type { IconProps } from "./icon-props"

const RESOURCE_ICONS: Record<Resource, ComponentType<IconProps>> = {
	lumber: LumberIcon,
	brick: BrickIcon,
	wool: WoolIcon,
	grain: GrainIcon,
	ore: OreIcon,
}

type ResourceIconProps = IconProps & {
	resource: Resource
	count?: number
}

export function ResourceIcon({ resource, count, className, size }: ResourceIconProps) {
	const Icon = RESOURCE_ICONS[resource]
	return (
		<span className="relative inline-flex shrink-0">
			<Icon className={className} size={size} />
			{count !== undefined && count > 0 && (
				<span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold leading-none">
					{count}
				</span>
			)}
		</span>
	)
}
