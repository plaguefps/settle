import { cn } from "@/lib/utils"

/** Pip centers in 24×24 viewBox (x, y). */
const PIP_LAYOUT: Record<number, ReadonlyArray<readonly [number, number]>> = {
	1: [[12, 12]],
	2: [
		[8, 8],
		[16, 16],
	],
	3: [
		[8, 8],
		[12, 12],
		[16, 16],
	],
	4: [
		[8, 8],
		[16, 8],
		[8, 16],
		[16, 16],
	],
	5: [
		[8, 8],
		[16, 8],
		[12, 12],
		[8, 16],
		[16, 16],
	],
	6: [
		[8, 7],
		[16, 7],
		[8, 12],
		[16, 12],
		[8, 17],
		[16, 17],
	],
}

type DieFaceProps = {
	value?: number
	size?: number
	className?: string
}

export function DieFace({ value, size = 40, className }: DieFaceProps) {
	const pips = value !== undefined && value >= 1 && value <= 6 ? (PIP_LAYOUT[value] ?? []) : []

	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			className={cn("drop-shadow-sm", className)}
			aria-hidden={value === undefined}
			role={value !== undefined ? "img" : undefined}
			aria-label={value !== undefined ? `Die showing ${value}` : undefined}
		>
			<rect
				x="1"
				y="1"
				width="22"
				height="22"
				rx="4"
				fill="#f8f8f6"
				stroke="#d4d4d0"
				strokeWidth="1"
			/>
			{pips.map(([cx, cy], i) => (
				<circle key={i} cx={cx} cy={cy} r="2.1" fill="#1e293b" />
			))}
		</svg>
	)
}

type DiceDisplayProps = {
	lastDice: [number, number] | null
	bobbing?: boolean
}

export function DiceDisplay({ lastDice, bobbing = false }: DiceDisplayProps) {
	const showValues = lastDice !== null
	const total = showValues ? lastDice[0] + lastDice[1] : null

	return (
		<div
			className="flex items-center gap-2 px-1 py-1"
			aria-live="polite"
			aria-label={total != null ? `Dice total ${total}` : undefined}
		>
			<DieFace
				value={showValues ? lastDice[0] : undefined}
				size={44}
				className={cn(bobbing && "animate-dice-bob")}
			/>
			<DieFace
				value={showValues ? lastDice[1] : undefined}
				size={44}
				className={cn(bobbing && "animate-dice-bob [animation-delay:350ms]")}
			/>
			{total != null && (
				<span className="min-w-[1.75rem] text-center text-lg font-bold tabular-nums text-foreground">
					{total}
				</span>
			)}
		</div>
	)
}
