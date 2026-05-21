import { useEffect, useRef, type ReactNode } from "react"
import { CityIcon, DiceIcon, ResourceIcon, RoadIcon, SettlementIcon } from "@/components/game/icons"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import type { GameLogEntry, GamePublicState } from "@/game/protocol/messages"
import { RESOURCES, type Resource } from "@/game/types"

type GameLogProps = {
	state: GamePublicState
}

function playerColor(state: GamePublicState, userId: string): string {
	return state.players.find((p) => p.userId === userId)?.color ?? "#64748b"
}

function playerName(state: GamePublicState, userId: string): string {
	return state.players.find((p) => p.userId === userId)?.displayName ?? "Unknown"
}

function PlayerName({ state, userId }: { state: GamePublicState; userId: string }) {
	return (
		<span className="font-semibold" style={{ color: playerColor(state, userId) }}>
			{playerName(state, userId)}
		</span>
	)
}

function LogPieceIcon({ piece, color }: { piece: "road" | "settlement" | "city"; color: string }) {
	if (piece === "settlement") return <SettlementIcon size={18} color={color} />
	if (piece === "road") return <RoadIcon size={18} color={color} />
	return <CityIcon size={18} color={color} />
}

function ResourceList({ resources }: { resources: Partial<Record<Resource, number>> }) {
	const items = RESOURCES.filter((r) => (resources[r] ?? 0) > 0)
	if (items.length === 0) {
		return <span className="text-muted-foreground">nothing</span>
	}
	return (
		<span className="inline-flex items-center gap-1 flex-wrap align-middle">
			{items.map((r) => (
				<ResourceIcon key={r} resource={r} count={resources[r]} size={20} />
			))}
		</span>
	)
}

function logPiece(entry: GameLogEntry): "road" | "settlement" | "city" | undefined {
	if (entry.kind === "placed" || entry.kind === "built") return entry.piece
	return undefined
}

function LogEntryContent({ state, entry }: { state: GamePublicState; entry: GameLogEntry }): ReactNode {
	switch (entry.kind) {
		case "turn_separator":
			return null
		case "placed":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> placed a {capitalize(entry.piece)}
				</>
			)
		case "built":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> built a {capitalize(entry.piece)}
				</>
			)
		case "rolled":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> rolled {entry.dice[0]} and {entry.dice[1]}
				</>
			)
		case "got_resources":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> got <ResourceList resources={entry.resources} />
				</>
			)
		case "discarded":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> discarded{" "}
					<ResourceList resources={entry.resources} />
				</>
			)
	}
}

function capitalize(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1)
}

export function GameLog({ state }: GameLogProps) {
	const entries = state.actionLog ?? []
	const scrollRootRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		const viewport = scrollRootRef.current?.querySelector('[data-slot="scroll-area-viewport"]')
		if (viewport) viewport.scrollTop = viewport.scrollHeight
	}, [entries.length])

	if (state.phase === "lobby" || entries.length === 0) {
		return null
	}

	return (
		<Card className="flex flex-col min-h-0 flex-1 bg-card shadow-sm border-0">
			<CardHeader className="py-3 px-4 shrink-0">
				<CardTitle className="text-sm font-semibold text-muted-foreground">Game Log</CardTitle>
			</CardHeader>
			<CardContent className="p-0 flex-1 min-h-0" ref={scrollRootRef}>
				<ScrollArea className="h-[200px] px-4 pb-4">
					<ul className="space-y-2 text-sm">
						{entries.map((entry, index) => {
							if (entry.kind === "turn_separator") {
								return (
									<li key={`sep-${index}`} className="py-1">
										<Separator />
									</li>
								)
							}

							const piece = logPiece(entry)
							const color =
								"userId" in entry ? playerColor(state, entry.userId) : undefined
							const showDice = entry.kind === "rolled"

							return (
								<li key={`log-${index}`} className="flex items-start gap-2">
									{piece && color && (
										<span className="shrink-0 mt-0.5">
											<LogPieceIcon piece={piece} color={color} />
										</span>
									)}
									{showDice && (
										<span className="shrink-0 mt-0.5 text-muted-foreground">
											<DiceIcon size={18} />
										</span>
									)}
									<span className="text-foreground/90 leading-snug">
										<LogEntryContent state={state} entry={entry} />
									</span>
								</li>
							)
						})}
					</ul>
				</ScrollArea>
			</CardContent>
		</Card>
	)
}
