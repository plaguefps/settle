import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { useEffect, useRef, type ReactNode } from "react"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import {
	CityIcon,
	DevCardIcon,
	DiceIcon,
	LogHexTile,
	MysteryCardIcon,
	ResourceIcon,
	RoadIcon,
	RobberIcon,
	SettlementIcon,
} from "@/frontend/components/game/icons"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { ScrollArea } from "@/frontend/components/ui/scroll-area"
import { Separator } from "@/frontend/components/ui/separator"
import { selectViewerActionLog } from "@/shared/game/core/game-log"
import { DEV_CARD_INFO } from "@/shared/game/dev-cards"
import { RESOURCES, type Piece, type Resource } from "@/shared/game/types"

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

function PieceLabel({ piece, color }: { piece: Piece; color: string }) {
	return (
		<span className="inline-flex items-center gap-1 align-middle">
			{capitalize(piece)}
			<LogPieceIcon piece={piece} color={color} />
		</span>
	)
}

const PIECE_LOG_ICON_SIZE = 18
const LOG_HEX_TILE_SIZE = 32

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
		case "built":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> built a{" "}
					<PieceLabel piece={entry.piece} color={playerColor(state, entry.userId)} />
					<VpGainedLabel piece={entry.piece} />
				</>
			)
		case "rolled": {
			const total = entry.dice[0] + entry.dice[1]
			if (total === 7) {
				return (
					<>
						<PlayerName state={state} userId={entry.userId} /> rolled{" "}
						<span className="inline-flex items-center gap-1 align-middle">
							Robber
							<RobberIcon size={PIECE_LOG_ICON_SIZE} />
						</span>
					</>
				)
			}
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> rolled{" "}
					<span className="inline-flex items-center gap-1 align-middle">
						{total}
						<DiceIcon size={PIECE_LOG_ICON_SIZE} />
					</span>
				</>
			)
		}
		case "moved_robber":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> moved the{" "}
					<span className="inline-flex items-center gap-1 align-middle">
						Robber
						<RobberIcon size={PIECE_LOG_ICON_SIZE} />
					</span>{" "}
					to <LogHexFromId state={state} hexId={entry.hexId} />
				</>
			)
		case "stole":
			if (entry.source === "monopoly" && entry.resource) {
				const resource = entry.resource
				return (
					<>
						<PlayerName state={state} userId={entry.thiefId} /> took{" "}
						<ResourceList resources={{ [resource]: entry.amount ?? 0 }} /> from all other players
					</>
				)
			}
			return (
				<span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
					<span className="inline-flex items-center gap-1 whitespace-nowrap">
						<PlayerName state={state} userId={entry.thiefId} />
						<span>stole</span>
						<span className="inline-flex shrink-0 items-center">
							{entry.resource ? (
								<ResourceIcon resource={entry.resource} size={PIECE_LOG_ICON_SIZE} />
							) : (
								<MysteryCardIcon size={PIECE_LOG_ICON_SIZE} />
							)}
						</span>
					</span>
					{entry.victimId && (
						<span className="inline-flex items-center gap-1 whitespace-nowrap">
							<span>from</span>
							<PlayerName state={state} userId={entry.victimId} />
						</span>
					)}
				</span>
			)
		case "insufficient_stock":
			return <>Insufficient stock to distribute resources</>
		case "robber_blocked_production":
			return (
				<>
					<LogHexFromId state={state} hexId={entry.hexId} />
					{" is blocked by the Robber. No resources produced."}
				</>
			)
		case "got_resources":
			if (entry.source === "year_of_plenty") {
				return (
					<>
						<PlayerName state={state} userId={entry.userId} /> took from the bank{" "}
						<ResourceList resources={entry.resources} />
					</>
				)
			}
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
		case "bought_dev_card":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> purchased a{" "}
					<DevCardIcon size={PIECE_LOG_ICON_SIZE} className="inline align-middle" />
				</>
			)
		case "activated_dev_card":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> played{" "}
					<DevCardIcon size={PIECE_LOG_ICON_SIZE} className="inline align-middle" />{" "}
					{DEV_CARD_INFO[entry.cardType].name}
				</>
			)
		case "bank_traded":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> gave bank{" "}
					<ResourceList resources={entry.gave} /> and took <ResourceList resources={entry.took} />
				</>
			)
		case "offered_trade":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> wants to give{" "}
					{entry.offerAny ? (
						<MysteryCardIcon size={PIECE_LOG_ICON_SIZE} />
					) : (
						<ResourceList resources={entry.offer} />
					)}{" "}
					for{" "}
					{entry.requestAny ? (
						<MysteryCardIcon size={PIECE_LOG_ICON_SIZE} />
					) : (
						<ResourceList resources={entry.request} />
					)}
				</>
			)
		case "accepted_trade":
			return (
				<>
					<PlayerName state={state} userId={entry.fromUserId} /> gave{" "}
					<PlayerName state={state} userId={entry.toUserId} />{" "}
					<ResourceList resources={entry.gave} /> for <ResourceList resources={entry.took} />
				</>
			)
		case "player_disconnected":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> disconnected
				</>
			)
		case "player_reconnected":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> reconnected
				</>
			)
	}
}

function capitalize(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1)
}

function vpGainedFromBuild(piece: Piece): number | null {
	if (piece === "settlement" || piece === "city") return 1
	return null
}

function VpGainedLabel({ piece }: { piece: Piece }) {
	const vp = vpGainedFromBuild(piece)
	if (vp === null) return null
	return <span className="text-muted-foreground"> (+{vp} VP)</span>
}

function LogHexFromId({ state, hexId }: { state: GamePublicState; hexId: number }) {
	const hex = state.board?.hexes[hexId]
	if (!hex) return <>hex {hexId}</>
	return <LogHexTile terrain={hex.terrain} number={hex.number} size={LOG_HEX_TILE_SIZE} />
}

type GameLogProps = {
	variant?: "card" | "overlay"
}

/** UI for game log. */
export function GameLog({ variant = "card" }: GameLogProps) {
	const { publicState, privateState } = useRoomViewerState()
	const scrollRootRef = useRef<HTMLDivElement>(null)
	const entries = publicState
		? selectViewerActionLog(publicState.actionLog ?? [], privateState?.actionLog)
		: []

	useEffect(() => {
		const el = scrollRootRef.current
		if (!el) return
		if (variant === "overlay") {
			el.scrollTop = el.scrollHeight
			return
		}
		const viewport = el.querySelector('[data-slot="scroll-area-viewport"]')
		if (viewport) viewport.scrollTop = viewport.scrollHeight
	}, [entries.length, variant])

	if (!publicState || entries.length === 0) {
		return null
	}

	const logList = (
		<ul className="space-y-2 text-sm">
			{entries.map((entry, index) => {
				if (entry.kind === "turn_separator") {
					return (
						<li key={`sep-${index}`} className="py-1">
							<Separator
								className={variant === "overlay" ? "bg-primary-foreground/20" : undefined}
							/>
						</li>
					)
				}

				return (
					<li
						key={`log-${index}`}
						className={
							variant === "overlay"
								? "leading-snug text-primary-foreground/90 drop-shadow-sm"
								: "leading-snug text-foreground/90"
						}
					>
						<LogEntryContent state={publicState} entry={entry} />
					</li>
				)
			})}
		</ul>
	)

	if (variant === "overlay") {
		return (
			<div
				ref={scrollRootRef}
				className="max-h-[45vh] [scrollbar-width:none] overflow-y-auto px-1 [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
			>
				{logList}
			</div>
		)
	}

	return (
		<Card className="flex min-h-0 flex-1 flex-col gap-0 border-0 bg-card py-0 shadow-sm">
			<CardHeader className="shrink-0 px-4 py-2.5">
				<CardTitle className="text-sm font-semibold text-muted-foreground">Game Log</CardTitle>
			</CardHeader>
			<CardContent className="flex min-h-0 flex-1 flex-col p-0" ref={scrollRootRef}>
				<ScrollArea className="min-h-0 flex-1 px-4 pb-4">{logList}</ScrollArea>
			</CardContent>
		</Card>
	)
}
