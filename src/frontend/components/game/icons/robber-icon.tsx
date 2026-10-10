import { iconSize, type IconProps } from "./icon-props"
import { RobberFigure, type RobberFigureVariant } from "./robber-figure"

type RobberIconProps = IconProps & {
	variant?: RobberFigureVariant
	color?: string
}

export function RobberIcon({ className, size, variant = "default", color }: RobberIconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 40 48" className={className} aria-hidden>
			<RobberFigure variant={variant} color={color} />
		</svg>
	)
}
