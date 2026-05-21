import { iconSize, type IconProps } from "./icon-props"

export function GrainIcon({ className, size }: IconProps) {
	const s = iconSize(size)
	return (
		<svg width={s} height={s} viewBox="0 0 24 24" className={className} aria-hidden>
			<rect width="24" height="24" rx="4" fill="#e6b422" />
			<path d="M12 3 Q14 8 12 12 Q10 8 12 3" fill="#c49a10" />
			<path d="M8 6 Q10 11 8 15 Q6 11 8 6" fill="#d4aa18" />
			<path d="M16 6 Q18 11 16 15 Q14 11 16 6" fill="#d4aa18" />
			<path d="M6 10 Q8 15 6 19 Q4 15 6 10" fill="#b08808" />
			<path d="M18 10 Q20 15 18 19 Q16 15 18 10" fill="#b08808" />
			<rect x="10" y="16" width="4" height="6" fill="#8b6910" />
		</svg>
	)
}
