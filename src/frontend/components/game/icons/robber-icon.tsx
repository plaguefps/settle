import { iconSize, type IconProps } from "./icon-props"
import { RobberFigure, type RobberFigureVariant } from "./robber-figure"

/** @deprecated Canvas uses {@link BOARD_ROBBER_URL}; kept for tests referencing SVG string. */
export const ROBBER_ICON_SVG = ""

type RobberIconProps = IconProps & {
	variant?: RobberFigureVariant
	/** Seat color tint for player-chip / chrome indicators. */
	color?: string
}

/** UI for robber icon. */
export function RobberIcon({ className, size, variant = "default", color }: RobberIconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 40 48" className={className} aria-hidden>
			<RobberFigure variant={variant} color={color} />
		</svg>
	)
}
