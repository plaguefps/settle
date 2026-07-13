type RobberFigurePalette = {
	shadow: string
	body: string
	stroke: string
	head: string
	highlight: string
}

const ROBBER_PALETTES = {
	default: {
		shadow: "rgba(0,0,0,0.3)",
		body: "#2a2a2a",
		stroke: "#111",
		head: "#333",
		highlight: "#555",
	},
	/** Lighter gray silhouette for dark chrome when no seat color is available. */
	gray: {
		shadow: "rgba(0,0,0,0.25)",
		body: "#94a3b8",
		stroke: "#64748b",
		head: "#a8b4c4",
		highlight: "#cbd5e1",
	},
} as const satisfies Record<string, RobberFigurePalette>

export type RobberFigureVariant = keyof typeof ROBBER_PALETTES

function paletteFromColor(color: string): RobberFigurePalette {
	return {
		shadow: "rgba(0,0,0,0.25)",
		body: color,
		stroke: `color-mix(in oklch, ${color} 65%, black)`,
		head: `color-mix(in oklch, ${color} 82%, white)`,
		highlight: `color-mix(in oklch, ${color} 40%, white)`,
	}
}

type RobberFigureProps = {
	variant?: RobberFigureVariant
	/** When set, tints the silhouette to this seat color (overrides variant). */
	color?: string
}

/** Shared robber silhouette used by {@link RobberIcon} and the Knight dev card. */
export function RobberFigure({ variant = "default", color }: RobberFigureProps = {}) {
	const palette = color ? paletteFromColor(color) : ROBBER_PALETTES[variant]

	return (
		<>
			<ellipse cx="20" cy="44" rx="12" ry="3" fill={palette.shadow} />
			<path
				d="M12 42 L12 22 Q20 14 28 22 L28 42 Z"
				fill={palette.body}
				stroke={palette.stroke}
				strokeWidth="1"
			/>
			<circle cx="20" cy="16" r="9" fill={palette.head} stroke={palette.stroke} strokeWidth="1" />
			<path d="M8 24 L4 28 L8 30 Z" fill={palette.body} />
			<path d="M32 24 L36 28 L32 30 Z" fill={palette.body} />
			<ellipse cx="17" cy="14" rx="2" ry="1" fill={palette.highlight} opacity="0.55" />
		</>
	)
}
