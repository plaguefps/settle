import type { GameLogEntry, GamePublicState } from "@/game/protocol/messages"
import { useEffect, useRef, type ReactNode } from "react"
import {
	CityIcon,
	DiceIcon,
	MysteryCardIcon,
	ResourceIcon,
	RoadIcon,
	RobberIcon,
	SettlementIcon,
} from "@/components/game/icons"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { RESOURCES, type Piece, type Resource } from "@/game/types"

type GameLogProps = {
	state: GamePublicState
}

function playerColor(state: GamePublicState, userId: string): string {
	return state.players.find(p => p.userId === userId)?.color ?? "#64748b"
}

function playerName(state: GamePublicState, userId: string): string {
	return state.players.find(p => p.userId === userId)?.displayName ?? "Unknown"
}

function PlayerName({ state, userId }: { state: GamePublicState; userId: string }) {
	return (
		<span className="font-semibold" style={{ color: playerColor(state, userId) }}>
			{playerName(state, userId)}
		</span>
	)
}

const PIECE_LOG_ICON_SIZE = 18

const PIECE_LOG_ICONS: Record<Piece, (color: string) => ReactNode> = {
	settlement: color => <SettlementIcon size={PIECE_LOG_ICON_SIZE} color={color} />,
	road: color => <RoadIcon size={PIECE_LOG_ICON_SIZE} color={color} />,
	city: color => <CityIcon size={PIECE_LOG_ICON_SIZE} color={color} />,
}

function LogPieceIcon({ piece, color }: { piece: Piece; color: string }) {
	return PIECE_LOG_ICONS[piece](color)
}

function ResourceList({ resources }: { resources: Partial<Record<Resource, number>> }) {
	const items = RESOURCES.filter(r => (resources[r] ?? 0) > 0)
	if (items.length === 0) {
		return <span className="text-muted-foreground">nothing</span>
	}
	return (
		<span className="inline-flex flex-wrap items-center gap-1 align-middle">
			{items.map(r => (
				<ResourceIcon key={r} resource={r} count={resources[r]} size={20} />
			))}
		</span>
	)
}

function logPiece(entry: GameLogEntry): Piece | undefined {
	if (entry.kind === "placed" || entry.kind === "built") return entry.piece
	return undefined
}

function LogEntryContent({
	state,
	entry,
}: {
	state: GamePublicState
	entry: GameLogEntry
}): ReactNode {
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
		case "rolled": {
			const total = entry.dice[0] + entry.dice[1]
			const label = total === 7 ? "Robber" : String(total)
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> rolled {label}
				</>
			)
		}
		case "moved_robber":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> moved the Robber to{" "}
					{formatHexLabel(state, entry.hexId)}
				</>
			)
		case "stole":
			return (
				<>
					<PlayerName state={state} userId={entry.thiefId} /> stole{" "}
					{entry.resource ? (
						<ResourceIcon resource={entry.resource} size={20} />
					) : (
						<MysteryCardIcon size={20} />
					)}{" "}
					from <PlayerName state={state} userId={entry.victimId} />
				</>
			)
		case "got_resources":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> got{" "}
					<ResourceList resources={entry.resources} />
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

function formatHexLabel(state: GamePublicState, hexId: number): string {
	const hex = state.board?.hexes[hexId]
	if (!hex) return `hex ${hexId}`
	const terrain = capitalize(hex.terrain)
	if (hex.number === null) return terrain
	return `${terrain} ${hex.number}`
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
		<Card className="flex min-h-0 flex-1 flex-col gap-0 border-0 bg-card py-0 shadow-sm">
			<CardHeader className="shrink-0 px-4 py-2.5">
				<CardTitle className="text-sm font-semibold text-muted-foreground">Game Log</CardTitle>
			</CardHeader>
			<CardContent className="flex min-h-0 flex-1 flex-col p-0" ref={scrollRootRef}>
				<ScrollArea className="min-h-0 flex-1 px-4 pb-4">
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
							const color = "userId" in entry ? playerColor(state, entry.userId) : undefined
							const diceTotal = entry.kind === "rolled" ? entry.dice[0] + entry.dice[1] : undefined
							const showDice = entry.kind === "rolled" && diceTotal !== 7
							const showRobber = entry.kind === "rolled" && diceTotal === 7
							const showRobberMove = entry.kind === "moved_robber"
							const showStole = entry.kind === "stole"

							return (
								<li key={`log-${index}`} className="flex items-start gap-2">
									{piece && color && (
										<span className="mt-0.5 shrink-0">
											<LogPieceIcon piece={piece} color={color} />
										</span>
									)}
									{(showRobber || showRobberMove) && (
										<span className="mt-0.5 shrink-0 text-muted-foreground">
											<RobberIcon size={18} />
										</span>
									)}
									{showDice && (
										<span className="mt-0.5 shrink-0 text-muted-foreground">
											<DiceIcon size={18} />
										</span>
									)}
									{showStole && (
										<span className="mt-0.5 shrink-0 text-muted-foreground">
											{entry.resource ? (
												<ResourceIcon resource={entry.resource} size={18} />
											) : (
												<MysteryCardIcon size={18} />
											)}
										</span>
									)}
									<span className="leading-snug text-foreground/90">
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
