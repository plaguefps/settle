import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** How long rolled values stay vivid before muting for all players. */
const ROLL_HIGHLIGHT_MS = 2_000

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

/** Tailwind size class so Button's default `[&_svg]:size-4` does not shrink dice. */
const DIE_PIXEL_SIZE_CLASS: Record<number, string> = {
	40: "size-10",
	44: "size-11",
}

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
			className={cn(
				"shrink-0 drop-shadow-sm",
				DIE_PIXEL_SIZE_CLASS[size],
				muted && "opacity-45",
				className,
			)}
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
	const [rollHighlight, setRollHighlight] = useState(false)
	const displayDice = lastDice ?? PLACEHOLDER_DICE
	const interactive = canRoll && onRollDice !== undefined
	const total = lastDice !== null ? lastDice[0] + lastDice[1] : null

	useEffect(() => {
		if (lastDice === null) {
			setRollHighlight(false)
			return
		}
		setRollHighlight(true)
		const timer = setTimeout(() => setRollHighlight(false), ROLL_HIGHLIGHT_MS)
		return () => clearTimeout(timer)
	}, [lastDice])

	// Vivid when you can roll, or for 2s after a roll; muted while waiting or after highlight fades.
	const muted = lastDice === null ? !canRoll : !rollHighlight

	const dice = (
		<>
			<DieFace
				value={displayDice[0]}
				size={44}
				muted={muted}
				className={cn(bobbing && "animate-dice-bob")}
			/>
			<DieFace
				value={displayDice[1]}
				size={44}
				muted={muted}
				className={cn(bobbing && "animate-dice-bob [animation-delay:350ms]")}
			/>
			{total != null && (
				<span className="min-w-[1.75rem] text-center text-lg font-bold tabular-nums text-foreground">
					{total}
				</span>
			)}
		</>
	)

	if (interactive) {
		return (
			<Button
				type="button"
				variant="ghost"
				onClick={onRollDice}
				className="h-auto gap-2 px-1 py-1 hover:bg-white/10"
				aria-label="Roll dice"
			>
				{dice}
			</Button>
		)
	}

	return (
		<div
			className="flex items-center gap-2 px-1 py-1"
			aria-live="polite"
			aria-label={total != null ? `Dice total ${total}` : undefined}
		>
			{dice}
		</div>
	)
}
