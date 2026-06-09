import { GameLog } from "@/frontend/components/game-room/game-log"

/** Transparent game log floating over the board on the right. */
export function GameLogOverlay() {
	return (
		<div className="pointer-events-none absolute top-2 right-2 z-20 flex w-72 max-w-[30vw] flex-col [&_*]:pointer-events-auto">
			<GameLog variant="overlay" />
		</div>
	)
}
