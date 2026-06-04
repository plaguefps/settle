import type { IconProps } from "./icon-props"
import type { Resource } from "@/shared/game/types"
import { RESOURCE_IMAGE_URL } from "@/shared/lib/game-image-assets"
import { cn } from "@/shared/lib/utils"
import { iconSize } from "./icon-props"

type ResourceIconProps = IconProps & {
	resource: Resource
	count?: number
}

/** UI for resource icon. */
export function ResourceIcon({ resource, count, className, size }: ResourceIconProps) {
	const s = iconSize(size)
	return (
		<span className="relative inline-flex shrink-0">
			<img
				src={RESOURCE_IMAGE_URL[resource]}
				alt=""
				width={s}
				height={s}
				className={cn("object-contain", className)}
				aria-hidden
			/>
			{count !== undefined && count > 0 && (
				<span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground">
					{count}
				</span>
			)}
		</span>
	)
}
