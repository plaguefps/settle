import { Schema } from "effect"
import { measured } from "./measured"

/** All sound effects available in `public/sounds/`, which `tools/sounds/` makes. */
export const SoundId = Schema.Literals([
	"road-built",
	"settlement-built",
	"city-built",
	"dice-roll",
	"robber-out",
	"robber-moved",
	"card-stolen",
	"card-discarded",
	"development-bought",
	"knight-played",
	"road-building-played",
	"year-of-plenty-played",
	"monopoly-played",
	"bank-traded",
	"trade-offered",
	"trade-proposed",
	"trade-accepted",
	"trade-declined",
	"trade-countered",
	"trade-closed",
	"trade-completed",
	"turn-ended",
	"award-earned",
	"game-won",
	"game-started",
	"your-turn",
	"timer-ending",
	"card-landed",
])

export type SoundId = typeof SoundId.Type

/** One variation slice inside an audio sprite file, in seconds. */
export type SpriteSlice = {
	readonly start: number
	readonly duration: number
}

/** How a sound bite is stored: either a full file or a multi-variation sprite. */
export type SoundSpec = {
	readonly src: string
	/**
	 * Milliseconds between the change and the sound, so that it is heard as its piece hits the board
	 * or its plaque arrives. It allows for the quiet at the start of the file.
	 */
	readonly after: number
} & (
	| { readonly kind: "full" }
	| { readonly kind: "sprite"; readonly slices: ReadonlyArray<SpriteSlice> }
)

/** When a piece is heard to hit the board: as `--animate-drop` squashes it, and a frame or so later. */
const pieceLands = 255

/** When the plaque of an award reaches its new holder. */
const plaqueArrives = 938

/** When the dice have come to rest. */
const diceRest = 560

const soundOf = (id: SoundId, after = 0): SoundSpec => {
	const { src, slices } = measured[id]

	return slices.length > 0 ? { kind: "sprite", src, after, slices } : { kind: "full", src, after }
}

/** A sound whose first contact is heard `moment` milliseconds after the change. */
const heardAt = (id: SoundId, moment: number) => soundOf(id, moment - measured[id].contact)

export const soundCatalog: Record<SoundId, SoundSpec> = {
	"road-built": heardAt("road-built", pieceLands),
	"settlement-built": heardAt("settlement-built", pieceLands),
	"city-built": heardAt("city-built", pieceLands),
	"dice-roll": soundOf("dice-roll"),
	"robber-out": soundOf("robber-out", diceRest),
	"robber-moved": soundOf("robber-moved"),
	"card-stolen": soundOf("card-stolen"),
	"card-discarded": soundOf("card-discarded"),
	"development-bought": soundOf("development-bought"),
	"knight-played": soundOf("knight-played"),
	"road-building-played": soundOf("road-building-played"),
	"year-of-plenty-played": soundOf("year-of-plenty-played"),
	"monopoly-played": soundOf("monopoly-played"),
	"bank-traded": soundOf("bank-traded"),
	"trade-offered": soundOf("trade-offered"),
	"trade-proposed": soundOf("trade-proposed"),
	"trade-accepted": soundOf("trade-accepted"),
	"trade-declined": soundOf("trade-declined"),
	"trade-countered": soundOf("trade-countered"),
	"trade-closed": soundOf("trade-closed"),
	"trade-completed": soundOf("trade-completed"),
	"turn-ended": soundOf("turn-ended"),
	"award-earned": heardAt("award-earned", plaqueArrives),
	// The piece or card that won comes down first.
	"game-won": soundOf("game-won", 600),
	"game-started": soundOf("game-started"),
	// It follows the contact of the move that passed the turn.
	"your-turn": soundOf("your-turn", 300),
	"timer-ending": soundOf("timer-ending"),
	"card-landed": soundOf("card-landed"),
}
