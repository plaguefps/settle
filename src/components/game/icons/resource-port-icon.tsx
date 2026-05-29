import type { Resource } from "@/game/types"
import { iconSize, type IconProps } from "./icon-props"

export function ResourcePortIcon({
	className,
	size,
	resource = "lumber",
}: IconProps & { resource?: Resource }) {
	const s = iconSize(size)
	const icon =
		resource === "grain" ? (
			<g fill="#d4a017">
				<path d="M40 18 L43 32 L37 32 Z" transform="translate(-16,-4) scale(0.45)" />
			</g>
		) : resource === "wool" ? (
			<ellipse cx="12" cy="11" rx="5" ry="3.5" fill="#7cb342" />
		) : resource === "brick" ? (
			<g fill="#b84a32">
				<rect x="8" y="8" width="4" height="2" />
				<rect x="13" y="8" width="4" height="2" />
			</g>
		) : resource === "ore" ? (
			<path d="M8 14 L12 6 L16 14 Z" fill="#6b7280" />
		) : (
			<path d="M12 7 L9 14 L12 12 L15 14 Z" fill="#2d5a27" />
		)

	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path d="M3 18 L12 8 L21 18 Z" fill="#8b6914" stroke="#5c4030" strokeWidth="0.5" />
			{icon}
			<text x="12" y="17" textAnchor="middle" fontSize="5" fill="#5c3020" fontWeight="bold">
				2:1
			</text>
		</svg>
	)
}
