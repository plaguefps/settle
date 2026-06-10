import { Button } from "@/frontend/components/ui/button"
import { cn } from "@/shared/lib/utils"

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

/** Tailwind size class so Button's default `[&_svg]:size-4` does not shrink dice. */
const DIE_PIXEL_SIZE_CLASS: Record<number, string> = {
	40: "size-10",
	44: "size-11",
}

/** Idle faces shown before the first roll of a match (1+1 or 6+6). */
export function idleDiceForRoom(roomId: string): [number, number] {
	let hash = 0
	for (let i = 0; i < roomId.length; i++) {
		hash = (hash * 31 + roomId.charCodeAt(i)) | 0
	}
	return hash % 2 === 0 ? [1, 1] : [6, 6]
}

/** Visual state for dice faces (testable without DOM). */
export function diceVisualState({
	canRoll,
	bobbing,
	isBeforeFirstRoll,
}: {
	canRoll: boolean
	bobbing: boolean
	isBeforeFirstRoll: boolean
}) {
	return {
		bobbingActive: bobbing && isBeforeFirstRoll,
		muted: !canRoll,
	}
}

type DieFaceProps = {
	value: number
	size?: number
	className?: string
	muted?: boolean
}

/** UI for die face. */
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
			aria-label={`Die showing ${value}`}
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
	displayDice: readonly [number, number]
	isBeforeFirstRoll: boolean
	bobbing?: boolean
	canRoll?: boolean
	onRollDice?: () => void
}

/** UI for dice display. */
export function DiceDisplay({
	displayDice,
	isBeforeFirstRoll,
	bobbing = false,
	canRoll = false,
	onRollDice,
}: DiceDisplayProps) {
	const interactive = canRoll && onRollDice !== undefined
	const { bobbingActive, muted } = diceVisualState({ canRoll, bobbing, isBeforeFirstRoll })

	const dice = (
		<>
			<DieFace
				value={displayDice[0]}
				size={44}
				muted={muted}
				className={cn(bobbingActive && "animate-dice-bob")}
			/>
			<DieFace
				value={displayDice[1]}
				size={44}
				muted={muted}
				className={cn(bobbingActive && "animate-dice-bob [animation-delay:350ms]")}
			/>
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
		<div className="flex items-center gap-2 px-1 py-1" aria-live="polite">
			{dice}
		</div>
	)
}
