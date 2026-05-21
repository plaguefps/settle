import type { IconProps } from "./icon-props"
import type { Resource } from "@/game/types"
import type { ComponentType } from "react"
import { BrickIcon } from "./brick-icon"
import { GrainIcon } from "./grain-icon"
import { LumberIcon } from "./lumber-icon"
import { OreIcon } from "./ore-icon"
import { WoolIcon } from "./wool-icon"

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
				<span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground">
					{count}
				</span>
			)}
		</span>
	)
}
