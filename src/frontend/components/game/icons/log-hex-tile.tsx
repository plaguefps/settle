import type { Terrain } from "@/shared/game/types"
import { useId } from "react"
import {
	HEX_BORDER_WIDTH,
	NUMBER_TOKEN_LIFT,
	NUMBER_TOKEN_PIP_RADIUS,
	NUMBER_TOKEN_PIP_SPACING,
	NUMBER_TOKEN_STACK_DOWN,
	NUMBER_TOKEN_STYLE,
} from "@/frontend/components/board/board-layout"
import { hexDrawDimensions, pointyTopHexPathD } from "@/frontend/components/game/icons/hex-path"
import { scalePx } from "@/shared/game/board/pixel-scale"
import { BOARD_NUMBER_TOKEN_URL, TERRAIN_IMAGE_URL } from "@/shared/lib/game-image-assets"
import { NUMBER_PIPS } from "@/shared/lib/game-theme"
import { cn } from "@/shared/lib/utils"

type LogHexTileProps = {
	terrain: Terrain
	number: number | null
	size?: number
	className?: string
}

const TERRAIN_LABEL: Record<Terrain, string> = {
	forest: "Forest",
	hills: "Hills",
	pasture: "Pasture",
	fields: "Fields",
	mountains: "Mountains",
	desert: "Desert",
}

/** Compact hex tile with number token for inline log display. */
export function LogHexTile({ terrain, number, size = 24, className }: LogHexTileProps) {
	const clipId = useId()
	const hexSize = size / 2
	const { w, h } = hexDrawDimensions(hexSize)
	const cx = w / 2
	const cy = h / 2
	const hexPath = pointyTopHexPathD(cx, cy, hexSize)
	const cover = hexSize * 2.4
	const ariaLabel = number != null ? `${TERRAIN_LABEL[terrain]} ${number}` : TERRAIN_LABEL[terrain]

	const isHot = number === 6 || number === 8
	const tokenStyle = NUMBER_TOKEN_STYLE[isHot ? "hot" : "normal"]
	const tokenRadius = scalePx(hexSize, tokenStyle.radius)
	const tokenCy = cy - scalePx(hexSize, NUMBER_TOKEN_LIFT)
	const discSize = tokenRadius * 2.35
	const fontSize = scalePx(hexSize, tokenStyle.font)
	const stackGap = scalePx(hexSize, tokenStyle.stackGap)
	const stackDown = scalePx(hexSize, NUMBER_TOKEN_STACK_DOWN)
	const pips = number != null ? (NUMBER_PIPS[number] ?? 0) : 0
	const pipRadius = scalePx(hexSize, NUMBER_TOKEN_PIP_RADIUS)
	const pipSpacing = scalePx(hexSize, NUMBER_TOKEN_PIP_SPACING)
	const numberY = (pips > 0 ? tokenCy - stackGap : tokenCy) + stackDown
	const pipY = tokenCy + stackGap + stackDown
	const digitColor = isHot ? "#b91c1c" : "#1a1a1a"
	const borderWidth = scalePx(hexSize, HEX_BORDER_WIDTH)

	return (
		<span className={cn("inline-block shrink-0 align-middle leading-none", className)}>
			<svg
				width={w}
				height={h}
				viewBox={`0 0 ${w} ${h}`}
				className="block"
				role="img"
				aria-label={ariaLabel}
			>
				<defs>
					<clipPath id={clipId}>
						<path d={hexPath} />
					</clipPath>
				</defs>
				<image
					href={TERRAIN_IMAGE_URL[terrain]}
					x={cx - cover / 2}
					y={cy - cover / 2}
					width={cover}
					height={cover}
					clipPath={`url(#${clipId})`}
					preserveAspectRatio="xMidYMid slice"
				/>
				<path
					d={hexPath}
					fill="none"
					stroke="rgba(0,0,0,0.28)"
					strokeWidth={borderWidth}
					strokeLinejoin="round"
				/>
				{number != null && (
					<>
						<image
							href={BOARD_NUMBER_TOKEN_URL}
							x={cx - discSize / 2}
							y={tokenCy - discSize / 2}
							width={discSize}
							height={discSize}
						/>
						<text
							x={cx}
							y={numberY}
							textAnchor="middle"
							dominantBaseline="middle"
							fill={digitColor}
							fontSize={fontSize}
							fontWeight="bold"
							fontFamily="Georgia, serif"
						>
							{number}
						</text>
						{pips > 0 &&
							Array.from({ length: pips }, (_, i) => {
								const startX = cx - ((pips - 1) * pipSpacing) / 2
								return (
									<circle
										key={i}
										cx={startX + i * pipSpacing}
										cy={pipY}
										r={pipRadius}
										fill={digitColor}
									/>
								)
							})}
					</>
				)}
			</svg>
		</span>
	)
}
