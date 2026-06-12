import type { DevCardType } from "@/shared/game/types"
import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { HandCoins, Trophy } from "lucide-react"
import { useId } from "react"
import { cn } from "@/shared/lib/utils"
import {
	KnightDevCardSymbol,
	RoadBuildingDevCardSymbol,
	YearOfPlentyDevCardSymbol,
} from "./dev-card-symbols"
import { iconSize, type IconProps } from "./icon-props"

type DevCardIconProps = IconProps & {
	type?: DevCardType
}

type LucideOverlayConfig = {
	className: string
	Icon: LucideIcon
	strokeWidth: number
}

const DEV_CARD_LUCIDE_OVERLAYS: Partial<Record<DevCardType, LucideOverlayConfig>> = {
	victory_point: {
		className: "top-[20%] left-[20%] size-[60%] text-amber-300",
		Icon: Trophy,
		strokeWidth: 2.25,
	},
	monopoly: {
		className: "top-[18%] left-[16%] size-[68%]",
		Icon: HandCoins,
		strokeWidth: 2,
	},
}

function DevCardFrame({ children }: { children: ReactNode }) {
	const clipId = useId()

	return (
		<>
			<defs>
				<clipPath id={clipId}>
					<rect x="3" y="2" width="18" height="20" rx="2" />
				</clipPath>
			</defs>
			<rect
				x="3"
				y="2"
				width="18"
				height="20"
				rx="2"
				fill="#6b4fa0"
				stroke="#4a3570"
				strokeWidth="1"
			/>
			<g clipPath={`url(#${clipId})`}>{children}</g>
		</>
	)
}

function DevCardSvgSymbol({ type }: { type: DevCardType }) {
	switch (type) {
		case "knight":
			return <KnightDevCardSymbol />
		case "road_building":
			return <RoadBuildingDevCardSymbol />
		case "year_of_plenty":
			return <YearOfPlentyDevCardSymbol />
		case "victory_point":
		case "monopoly":
			return null
		default: {
			const _exhaustive: never = type
			return _exhaustive
		}
	}
}

function GenericDevCardSymbol() {
	return (
		<>
			<circle cx="12" cy="12" r="5" fill="none" stroke="#fff" strokeWidth="2" />
			<path d="M12 9 L12 15 M9 12 L15 12" stroke="#fff" strokeWidth="2" />
		</>
	)
}

/** UI for dev card icon. Pass `type` to show a card-specific symbol. */
export function DevCardIcon({ className, size, type }: DevCardIconProps) {
	const s = iconSize(size)
	const overlay = type ? DEV_CARD_LUCIDE_OVERLAYS[type] : undefined
	const symbol = type ? <DevCardSvgSymbol type={type} /> : <GenericDevCardSymbol />

	return (
		<span
			className={cn("relative shrink-0", className)}
			style={{ width: s, height: s, display: "inline-block", verticalAlign: "middle" }}
			aria-hidden
		>
			<svg
				width={s}
				height={s}
				viewBox="0 0 24 24"
				className="size-full"
				style={{ width: s, height: s }}
			>
				<DevCardFrame>{symbol}</DevCardFrame>
			</svg>
			{overlay && (
				<span className={cn("absolute text-amber-200", overlay.className)}>
					<overlay.Icon className="size-full" strokeWidth={overlay.strokeWidth} />
				</span>
			)}
		</span>
	)
}
