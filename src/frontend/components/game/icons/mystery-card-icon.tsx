import { iconSize, type IconProps } from "./icon-props"

/** UI for mystery card icon. */
export function MysteryCardIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect
				x="3"
				y="2"
				width="18"
				height="20"
				rx="2"
				fill="#475569"
				stroke="#334155"
				strokeWidth="1"
			/>
			<text
				x="12"
				y="12"
				textAnchor="middle"
				dominantBaseline="central"
				fontSize="10"
				fontWeight="700"
				fill="#e2e8f0"
				fontFamily="system-ui, sans-serif"
			>
				{"?"}
			</text>
		</svg>
	)
}
