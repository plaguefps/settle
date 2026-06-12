import { useId } from "react"
import { RobberFigure } from "./robber-figure"

/** Wood road segment used by Road Building dev card icon. */
function WoodRoadSegment({
	x,
	y,
	rotate,
	woodGradientId,
	length = 11,
	thickness = 3,
	anchor = "start",
}: {
	x: number
	y: number
	rotate: number
	woodGradientId: string
	length?: number
	thickness?: number
	anchor?: "start" | "center"
}) {
	const highlightEnd = length - 2
	const centerOffset = anchor === "center" ? -length / 2 : 0
	const verticalCenter = anchor === "center" ? -thickness / 2 : 0
	const shadowOffset = thickness * 0.35

	return (
		<g
			transform={`translate(${x} ${y}) rotate(${rotate}) translate(${centerOffset} ${verticalCenter})`}
		>
			<rect
				x="0"
				y={shadowOffset}
				width={length}
				height={thickness * 0.65}
				rx={thickness * 0.35}
				fill="rgba(0,0,0,0.18)"
			/>
			<rect
				x="0"
				y={shadowOffset * 0.75}
				width={length}
				height={thickness}
				rx={thickness / 2}
				fill={`url(#${woodGradientId})`}
				stroke="#5c4030"
				strokeWidth="0.35"
			/>
			<line
				x1="1.5"
				y1={thickness / 2 + shadowOffset * 0.75}
				x2={highlightEnd}
				y2={thickness / 2 + shadowOffset * 0.75}
				stroke="rgba(255,255,255,0.22)"
				strokeWidth="0.35"
			/>
		</g>
	)
}

/** Knight dev card symbol (shared robber silhouette). */
export function KnightDevCardSymbol() {
	return (
		<g transform="translate(2 0) scale(0.5)">
			<RobberFigure />
		</g>
	)
}

/** Road Building dev card symbol (two free roads). */
export function RoadBuildingDevCardSymbol() {
	const woodGradientId = useId()

	return (
		<>
			<defs>
				<linearGradient id={woodGradientId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="#c49a6c" />
					<stop offset="100%" stopColor="#8b6914" />
				</linearGradient>
			</defs>
			<WoodRoadSegment
				x={12}
				y={12}
				rotate={-36}
				length={15}
				thickness={4}
				anchor="center"
				woodGradientId={woodGradientId}
			/>
			<WoodRoadSegment
				x={12}
				y={12}
				rotate={36}
				length={15}
				thickness={4}
				anchor="center"
				woodGradientId={woodGradientId}
			/>
		</>
	)
}

/** Year of Plenty dev card symbol (take two from the bank). */
export function YearOfPlentyDevCardSymbol() {
	return (
		<>
			<rect
				x="6.5"
				y="5.5"
				width="11"
				height="13"
				rx="1.5"
				fill="#f5e6c8"
				stroke="#c9a227"
				strokeWidth="0.7"
			/>
			<text
				x="12"
				y="13.5"
				textAnchor="middle"
				fontSize="8"
				fontWeight="700"
				fill="#6b5210"
				fontFamily="system-ui, sans-serif"
			>
				<tspan>+</tspan>
				<tspan dx="-0.75">2</tspan>
			</text>
		</>
	)
}
