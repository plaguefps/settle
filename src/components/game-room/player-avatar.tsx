import { iconSize, type IconProps } from "@/components/game/icons/icon-props"

type PlayerAvatarProps = IconProps & {
	color: string
	initial: string
}

export function PlayerAvatar({ color, initial, className, size = 48 }: PlayerAvatarProps) {
	const s = iconSize(size)

	return (
		<svg width={s} height={s} viewBox="0 0 48 48" className={className} aria-hidden>
			<defs>
				<linearGradient
					id={`avatar-${initial}`}
					x1="24"
					y1="4"
					x2="24"
					y2="44"
					gradientUnits="userSpaceOnUse"
				>
					<stop offset="0%" stopColor={color} stopOpacity="1" />
					<stop offset="100%" stopColor={color} stopOpacity="0.75" />
				</linearGradient>
			</defs>
			<path
				d="M24 4 L40 12 L40 28 Q24 44 8 28 L8 12 Z"
				fill={`url(#avatar-${initial})`}
				stroke="rgba(255,255,255,0.35)"
				strokeWidth="1.5"
			/>
			<circle cx="24" cy="22" r="10" fill="rgba(0,0,0,0.15)" />
			<text
				x="24"
				y="26"
				textAnchor="middle"
				fontSize="14"
				fontWeight="700"
				fill="#fff"
				fontFamily="Cinzel, Georgia, serif"
			>
				{initial}
			</text>
		</svg>
	)
}
