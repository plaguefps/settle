import type { Piece } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"

/** Turn prompt props. */
export type TurnPromptProps = {
	phase: string
	isMyTurn: boolean
	buildMode: Piece | null
	pendingDiscard: boolean
	discardRequired?: number
	canMoveRobber: boolean
	hasRolled: boolean
	setupPendingRoad?: boolean
	setupIsMyTurn?: boolean
	winnerId?: string | null
	userId: UserId
	currentPlayerName?: string
}

/** Returns turn prompt text. */
export function getTurnPromptText(props: TurnPromptProps): string {
	const {
		phase,
		isMyTurn,
		buildMode,
		pendingDiscard,
		discardRequired,
		canMoveRobber,
		hasRolled,
		setupPendingRoad,
		setupIsMyTurn,
		winnerId,
		userId,
		currentPlayerName,
	} = props

	if (winnerId) {
		return winnerId === userId ? "You win!" : "Game over"
	}
	if (phase === "setup") {
		if (!setupIsMyTurn) {
			return currentPlayerName ? `Waiting for ${currentPlayerName}…` : "Waiting for another player…"
		}
		return setupPendingRoad ? "Build Road" : "Build Settlement"
	}
	if (phase !== "playing" || !isMyTurn) {
		return currentPlayerName ? `${currentPlayerName}'s turn` : "Waiting…"
	}
	if (pendingDiscard && discardRequired) {
		return `Discard ${discardRequired} cards`
	}
	if (canMoveRobber) return "Move the Robber"
	if (buildMode === "road") return "Build Road"
	if (buildMode === "settlement") return "Build Settlement"
	if (buildMode === "city") return "Upgrade to City"
	if (!hasRolled) return "Click the dice to roll"
	return "Your turn"
}

/** UI for turn prompt. */
export function TurnPrompt(props: TurnPromptProps) {
	return (
		<div className="flex min-w-0 flex-1 items-center justify-center">
			<p className="truncate px-4 text-base font-semibold text-foreground">
				{getTurnPromptText(props)}
			</p>
		</div>
	)
}
