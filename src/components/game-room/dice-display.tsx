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

const PLACEHOLDER_DICE: [number, number] = [1, 1]

type DieFaceProps = {
	value: number
	size?: number
	className?: string
	muted?: boolean
}

export function DieFace({ value, size = 40, className, muted = false }: DieFaceProps) {
	const pips = value >= 1 && value <= 6 ? (PIP_LAYOUT[value] ?? []) : []

	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			className={cn("drop-shadow-sm", muted && "opacity-45", className)}
			role="img"
			aria-label={muted ? "Die not rolled" : `Die showing ${value}`}
		>
			<rect
				x="1"
				y="1"
				width="22"
				height="22"
				rx="4"
				fill={muted ? "#ececea" : "#f8f8f6"}
				stroke={muted ? "#e2e2de" : "#d4d4d0"}
				strokeWidth="1"
			/>
			{pips.map(([cx, cy], i) => (
				<circle key={i} cx={cx} cy={cy} r="2.1" fill={muted ? "#94a3b8" : "#1e293b"} />
			))}
		</svg>
	)
}

type DiceDisplayProps = {
	lastDice: [number, number] | null
	bobbing?: boolean
	canRoll?: boolean
	onRollDice?: () => void
}

export function DiceDisplay({
	lastDice,
	bobbing = false,
	canRoll = false,
	onRollDice,
}: DiceDisplayProps) {
	const hasRolled = lastDice !== null
	const displayDice = lastDice ?? PLACEHOLDER_DICE
	const interactive = canRoll && onRollDice !== undefined

	const dice = (
		<>
			<DieFace
				value={displayDice[0]}
				size={44}
				muted={!hasRolled}
				className={cn(bobbing && "animate-dice-bob")}
			/>
			<DieFace
				value={displayDice[1]}
				size={44}
				muted={!hasRolled}
				className={cn(bobbing && "animate-dice-bob [animation-delay:350ms]")}
			/>
		</>
	)

	if (interactive) {
		return (
			<button
				type="button"
				onClick={onRollDice}
				className={cn(
					"flex items-center gap-2 rounded-md px-1 py-1 transition-colors",
					"cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none",
				)}
				aria-label="Roll dice"
			>
				{dice}
			</button>
		)
	}

	return (
		<div className="flex items-center gap-2 px-1 py-1" aria-live="polite">
			{dice}
		</div>
	)
}
