import { useEffect, useRef, type ReactNode } from "react"
import type { GameLogEntry, GamePublicState } from "@/game/protocol/messages"
import { formatResourceList } from "@/game/state/game-log"

function playerColor(state: GamePublicState, userId: string): string {
	return state.players.find((p) => p.userId === userId)?.color ?? "#94a3b8"
}

function playerName(state: GamePublicState, userId: string): string {
	return state.players.find((p) => p.userId === userId)?.displayName ?? "Unknown"
}

function PlayerName({
	state,
	userId,
}: {
	state: GamePublicState
	userId: string
}) {
	return (
		<span className="font-medium" style={{ color: playerColor(state, userId) }}>
			{playerName(state, userId)}
		</span>
	)
}

function formatLogEntry(state: GamePublicState, entry: GameLogEntry): ReactNode {
	switch (entry.kind) {
		case "turn_separator":
			return null
		case "placed":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> placed a{" "}
					{capitalize(entry.piece)}
				</>
			)
		case "built":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> built a{" "}
					{capitalize(entry.piece)}
				</>
			)
		case "rolled":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> rolled {entry.dice[0]} and{" "}
					{entry.dice[1]}
				</>
			)
		case "got_resources":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> got{" "}
					{formatResourceList(entry.resources)}
				</>
			)
		case "discarded":
			return (
				<>
					<PlayerName state={state} userId={entry.userId} /> discarded{" "}
					{formatResourceList(entry.resources)}
				</>
			)
	}
}

function capitalize(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1)
}

export function GameLog({ state }: { state: GamePublicState }) {
	const scrollRef = useRef<HTMLDivElement>(null)
	const entries = state.actionLog ?? []

	useEffect(() => {
		const el = scrollRef.current
		if (el) el.scrollTop = el.scrollHeight
	}, [entries.length])

	if (state.phase === "lobby" || entries.length === 0) {
		return null
	}

	return (
		<div className="bg-slate-800 rounded-lg p-4 flex flex-col max-h-64">
			<h3 className="font-semibold text-sm text-slate-400 uppercase shrink-0">Game Log</h3>
			<div ref={scrollRef} className="mt-2 overflow-y-auto space-y-1.5 text-sm text-slate-300 min-h-0 flex-1">
				{entries.map((entry, index) =>
					entry.kind === "turn_separator" ? (
						<hr key={`sep-${index}`} className="border-slate-600 my-2" />
					) : (
						<p key={`log-${index}`} className="leading-snug">
							{formatLogEntry(state, entry)}
						</p>
					),
				)}
			</div>
		</div>
	)
}
