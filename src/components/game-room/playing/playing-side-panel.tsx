import { useState } from "react"
import { BankResourceBar } from "@/components/game-room/bank-resource-bar"
import { ResourceIcon } from "@/components/game/icons"
import { Button } from "@/components/ui/button"
import type { GameAction, GamePublicState } from "@/game/protocol/messages"
import { resourceCount } from "@/game/state/types"
import { emptyHand, RESOURCES, type Resource, type ResourceHand } from "@/game/types"

type PlayingSidePanelProps = {
	publicState: GamePublicState
	userId: string
	pendingDiscard: boolean
	hand: ResourceHand
	discardRequired: number
	canMoveRobber: boolean
	robberHexPick: number | null
	stealTargets: { userId: string; displayName: string }[]
	onRobberHexPickChange: (hexId: number | null) => void
	sendAction: (action: GameAction) => void
}

export function PlayingSidePanel({
	publicState,
	userId,
	pendingDiscard,
	hand,
	discardRequired,
	canMoveRobber,
	robberHexPick,
	stealTargets,
	onRobberHexPickChange,
	sendAction,
}: PlayingSidePanelProps) {
	const isMyTurn = publicState.currentPlayerId === userId

	return (
		<>
			{pendingDiscard && (
				<DiscardPanel
					hand={hand}
					required={discardRequired}
					onConfirm={(cards) => sendAction({ type: "discard", cards })}
				/>
			)}

			{canMoveRobber && robberHexPick !== null && stealTargets.length > 0 && (
				<div className="space-y-2 p-3 bg-card rounded-lg">
					<p className="text-xs font-medium text-muted-foreground">Steal from:</p>
					{stealTargets.map((target) => (
						<Button
							key={target.userId}
							type="button"
							variant="destructive"
							size="sm"
							className="w-full"
							onClick={() => {
								sendAction({
									type: "move_robber",
									hexId: robberHexPick,
									stealFrom: target.userId,
								})
								onRobberHexPickChange(null)
							}}
						>
							{target.displayName}
						</Button>
					))}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="w-full"
						onClick={() => onRobberHexPickChange(null)}
					>
						Cancel
					</Button>
				</div>
			)}

			{canMoveRobber && robberHexPick === null && (
				<p className="text-xs text-amber-200 px-1">
					Move the robber — click a highlighted hex on the board
				</p>
			)}

			{isMyTurn && publicState.pendingRobberMove && publicState.pendingDiscard.length > 0 && (
				<p className="text-xs text-amber-200 px-1">
					Waiting for players to discard before moving the robber…
				</p>
			)}

			<BankResourceBar />

			{publicState.winnerId && (
				<p className="text-amber-300 font-bold text-center py-2">
					{publicState.winnerId === userId ? "You win!" : "Game over"}
				</p>
			)}
		</>
	)
}

function DiscardPanel({
	hand,
	required,
	onConfirm,
}: {
	hand: ResourceHand
	required: number
	onConfirm: (cards: Record<Resource, number>) => void
}) {
	const [selected, setSelected] = useState<ResourceHand>(() => emptyHand())
	const selectedTotal = resourceCount(selected)

	function adjust(resource: Resource, delta: number) {
		setSelected((prev) => {
			const next = { ...prev }
			const max = hand[resource]
			next[resource] = Math.max(0, Math.min(max, (prev[resource] ?? 0) + delta))
			return next
		})
	}

	return (
		<div className="space-y-2 border border-destructive/50 rounded-lg p-3 bg-card">
			<p className="text-sm text-destructive font-medium">
				Discard {required} cards ({selectedTotal}/{required})
			</p>
			{RESOURCES.map((r) =>
				hand[r] > 0 ? (
					<div key={r} className="flex items-center justify-between gap-2">
						<ResourceIcon resource={r} size={28} />
						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="outline"
								size="icon"
								className="size-7"
								onClick={() => adjust(r, -1)}
								disabled={(selected[r] ?? 0) <= 0}
							>
								−
							</Button>
							<span className="w-6 text-center text-sm">{selected[r] ?? 0}</span>
							<Button
								type="button"
								variant="outline"
								size="icon"
								className="size-7"
								onClick={() => adjust(r, 1)}
								disabled={(selected[r] ?? 0) >= hand[r] || selectedTotal >= required}
							>
								+
							</Button>
						</div>
					</div>
				) : null,
			)}
			<Button
				type="button"
				variant="destructive"
				className="w-full"
				onClick={() => onConfirm(selected)}
				disabled={selectedTotal !== required}
			>
				Confirm discard
			</Button>
		</div>
	)
}
