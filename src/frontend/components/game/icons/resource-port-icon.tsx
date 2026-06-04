import type { Resource } from "@/shared/game/types"
import { RESOURCE_IMAGE_URL } from "@/shared/lib/game-image-assets"
import { iconSize, type IconProps } from "./icon-props"

/** UI for resource port icon. */
export function ResourcePortIcon({
	className,
	size,
	resource = "lumber",
}: IconProps & { resource?: Resource }) {
	const s = iconSize(size)
	return (
		<span className={className} style={{ width: s, height: s, display: "inline-block" }}>
			<img
				src={RESOURCE_IMAGE_URL[resource]}
				alt=""
				width={s}
				height={s}
				className="rounded-full border border-[#5c4030] bg-[#fffef8] object-contain p-0.5"
				aria-hidden
			/>
		</span>
	)
}
