import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { LobbyPanel } from "@/frontend/components/game-room/lobby-panel"
import { PlayerList } from "@/frontend/components/game-room/player-list"
import { RoomSettingsPanel } from "@/frontend/components/game-room/room-settings-panel"
import { seatsCanBeginMatch } from "@/shared/game/core/can-begin-match"

type RoomLobbyViewProps = {
	publicState: GamePublicState | null
	connected: boolean
	userId: UserId
	sendAction: (action: GameAction) => void
}

/** Pre-game room UI: players on the left, settings and start controls on the right. */
export function RoomLobbyView({ publicState, connected, userId, sendAction }: RoomLobbyViewProps) {
	if (!publicState) {
		return (
			<p className="text-center text-sm text-muted-foreground">
				{connected ? "Syncing room state…" : "Connecting to room…"}
			</p>
		)
	}

	const isHost = publicState.hostId === userId
	const me = publicState.players.find(p => p.userId === userId)
	const canStart = isHost && seatsCanBeginMatch(publicState.players)
	const canAddBot = isHost && publicState.players.length < 4

	return (
		<div className="space-y-6">
			<div className="max-w-xl">
				<p className="text-sm font-medium tracking-wide text-primary uppercase">Room lobby</p>
				<h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Get ready to play</h2>
				<p className="mt-2 text-sm text-muted-foreground">
					Ready up when you are set. The host can tune the match and start once everyone is ready.
				</p>
			</div>

			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
				<PlayerList
					players={publicState.players}
					disconnectedUserIds={publicState.disconnectedUserIds}
					userId={userId}
					isHost={isHost}
					phase="lobby"
					onKick={id => sendAction({ type: "kick_player", playerId: id })}
					onRemoveBot={id => sendAction({ type: "remove_bot", playerId: id })}
				/>

				<div className="space-y-6">
					<RoomSettingsPanel
						settings={publicState.settings}
						isHost={isHost}
						onUpdate={settings => sendAction({ type: "update_settings", settings })}
					/>
					<LobbyPanel
						isHost={isHost}
						isPublic={publicState.isPublic}
						meReady={me?.ready ?? false}
						canStart={canStart}
						canAddBot={canAddBot}
						connected={connected}
						onToggleReady={() => sendAction({ type: "toggle_ready" })}
						onSetVisibility={pub => sendAction({ type: "set_visibility", public: pub })}
						onAddBot={() => sendAction({ type: "add_bot" })}
						onStart={() => sendAction({ type: "start_game" })}
					/>
				</div>
			</div>
		</div>
	)
}
