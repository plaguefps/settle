import { iconSize, type IconProps } from "./icon-props"

/** UI for trade icon. */
export function TradeIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<path
				d="M7 7 L17 17 M17 7 L7 17"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
			/>
			<path d="M4 12 L8 8 L8 16 Z" fill="currentColor" />
			<path d="M20 12 L16 16 L16 8 Z" fill="currentColor" />
		</svg>
	)
}
