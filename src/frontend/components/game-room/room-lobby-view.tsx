import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { LobbyPanel } from "@/frontend/components/game-room/lobby-panel"
import { PlayerList } from "@/frontend/components/game-room/player-list"
import { RoomSettingsPanel } from "@/frontend/components/game-room/room-settings-panel"
import { isBotPlayer } from "@/shared/game/bots/bot-player"

type RoomLobbyViewProps = {
	publicState: GamePublicState | null
	connected: boolean
	userId: string
	sendAction: (action: GameAction) => void
}

/** Pre-game room UI: players, settings, ready up, and start controls. */
export function RoomLobbyView({ publicState, connected, userId, sendAction }: RoomLobbyViewProps) {
	if (!publicState) {
		return (
			<p className="text-center text-sm text-primary-foreground/70">
				{connected ? "Syncing room state…" : "Connecting to room…"}
			</p>
		)
	}

	const isHost = publicState.hostId === userId
	const me = publicState.players.find(p => p.userId === userId)
	const allHumansReady = publicState.players.every(p => isBotPlayer(p) || p.ready)
	const canStart = isHost && allHumansReady && publicState.players.length >= 2
	const canAddBot = isHost && publicState.players.length < 4

	return (
		<div className="space-y-6">
			<div className="text-center">
				<h2 className="text-xl font-semibold">Get ready to play</h2>
				<p className="mt-1 text-sm text-primary-foreground/70">
					Ready up when you are set. The host can add bots and start the game.
				</p>
			</div>

			<div className="grid gap-6 md:grid-cols-2">
				<div className="space-y-4">
					<PlayerList
						players={publicState.players}
						disconnectedUserIds={publicState.disconnectedUserIds}
						userId={userId}
						isHost={isHost}
						phase="lobby"
						onKick={id => sendAction({ type: "kick_player", playerId: id })}
						onRemoveBot={id => sendAction({ type: "remove_bot", playerId: id })}
					/>
					<RoomSettingsPanel
						settings={publicState.settings}
						isHost={isHost}
						onUpdate={settings => sendAction({ type: "update_settings", settings })}
					/>
				</div>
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
	)
}
