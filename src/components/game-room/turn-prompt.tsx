type BuildMode = "road" | "settlement" | "city"

export type TurnPromptProps = {
	phase: string
	isMyTurn: boolean
	buildMode: BuildMode | null
	pendingDiscard: boolean
	discardRequired?: number
	canMoveRobber: boolean
	hasRolled: boolean
	setupPendingRoad?: boolean
	setupIsMyTurn?: boolean
	winnerId?: string | null
	userId: string
	currentPlayerName?: string
}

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
		return setupPendingRoad ? "Place Road" : "Place Settlement"
	}
	if (phase !== "playing" || !isMyTurn) {
		return currentPlayerName ? `${currentPlayerName}'s turn` : "Waiting…"
	}
	if (pendingDiscard && discardRequired) {
		return `Discard ${discardRequired} cards`
	}
	if (canMoveRobber) return "Move the Robber"
	if (buildMode === "road") return "Place Road"
	if (buildMode === "settlement") return "Place Settlement"
	if (buildMode === "city") return "Upgrade to City"
	if (!hasRolled) return "Roll Dice"
	return "Your turn"
}

export function TurnPrompt(props: TurnPromptProps) {
	return (
		<div className="flex-1 flex items-center justify-center min-w-0">
			<p className="text-base font-semibold text-foreground truncate px-4">
				{getTurnPromptText(props)}
			</p>
		</div>
	)
}
