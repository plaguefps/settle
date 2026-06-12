import { iconSize, type IconProps } from "./icon-props"
import { RobberFigure } from "./robber-figure"

/** @deprecated Canvas uses {@link BOARD_ROBBER_URL}; kept for tests referencing SVG string. */
export const ROBBER_ICON_SVG = ""

/** UI for robber icon. */
export function RobberIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 40 48" className={className} aria-hidden>
			<RobberFigure />
		</svg>
	)
}
