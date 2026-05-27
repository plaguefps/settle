import { iconSize, type IconProps } from "./icon-props"

export function MysteryCardIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 28" className={className} aria-hidden>
			<defs>
				<linearGradient
					id="mystery-stack"
					x1="12"
					y1="2"
					x2="12"
					y2="26"
					gradientUnits="userSpaceOnUse"
				>
					<stop offset="0%" stopColor="#5a6a7a" />
					<stop offset="100%" stopColor="#334155" />
				</linearGradient>
			</defs>
			<rect x="5" y="4" width="14" height="18" rx="2" fill="#475569" opacity="0.5" />
			<rect x="3" y="2" width="14" height="18" rx="2" fill="#64748b" opacity="0.7" />
			<rect
				x="1"
				y="0"
				width="14"
				height="18"
				rx="2"
				fill="url(#mystery-stack)"
				stroke="#94a3b8"
				strokeWidth="1"
			/>
			<text
				x="8"
				y="12"
				textAnchor="middle"
				fontSize="9"
				fontWeight="700"
				fill="#e2e8f0"
				fontFamily="Georgia, serif"
			>
				?
			</text>
		</svg>
	)
}
