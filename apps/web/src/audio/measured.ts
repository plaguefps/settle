// Written by `vpr sounds`, which measured the files it made. Do not edit.

/** Each file, the milliseconds until it is first heard, and its takes, in seconds. */
export const measured = {
	"road-built": {
		src: "/sounds/road_built.mp3",
		contact: 5,
		slices: [
			{ start: 0.065, duration: 0.228 },
			{ start: 0.325, duration: 0.248 },
			{ start: 0.61, duration: 0.242 },
			{ start: 0.886, duration: 0.252 },
			{ start: 1.174, duration: 0.256 },
		],
	},
	"settlement-built": {
		src: "/sounds/settlement_built.mp3",
		contact: 5,
		slices: [
			{ start: 0.067, duration: 0.243 },
			{ start: 0.344, duration: 0.265 },
			{ start: 0.641, duration: 0.231 },
			{ start: 0.91, duration: 0.26 },
			{ start: 1.206, duration: 0.23 },
		],
	},
	"city-built": {
		src: "/sounds/city_built.mp3",
		contact: 5,
		slices: [
			{ start: 0.065, duration: 0.299 },
			{ start: 0.401, duration: 0.282 },
			{ start: 0.719, duration: 0.302 },
		],
	},
	"dice-roll": {
		src: "/sounds/dice_roll.mp3",
		contact: 8,
		slices: [
			{ start: 0.063, duration: 0.621 },
			{ start: 0.714, duration: 0.659 },
			{ start: 1.407, duration: 0.724 },
			{ start: 2.164, duration: 0.645 },
			{ start: 2.843, duration: 0.688 },
			{ start: 3.562, duration: 0.577 },
		],
	},
	"robber-out": { src: "/sounds/robber_out.mp3", contact: 9, slices: [] },
	"robber-moved": { src: "/sounds/robber_moved.mp3", contact: 205, slices: [] },
	"card-stolen": {
		src: "/sounds/card_stolen.mp3",
		contact: 47,
		slices: [
			{ start: 0.073, duration: 0.486 },
			{ start: 0.602, duration: 0.479 },
		],
	},
	"card-discarded": {
		src: "/sounds/card_discarded.mp3",
		contact: 11,
		slices: [
			{ start: 0.068, duration: 0.42 },
			{ start: 0.526, duration: 0.451 },
			{ start: 1.016, duration: 0.435 },
		],
	},
	"development-bought": { src: "/sounds/development_bought.mp3", contact: 51, slices: [] },
	"knight-played": { src: "/sounds/knight_played.mp3", contact: 59, slices: [] },
	"road-building-played": { src: "/sounds/road_building_played.mp3", contact: 54, slices: [] },
	"year-of-plenty-played": { src: "/sounds/year_of_plenty_played.mp3", contact: 42, slices: [] },
	"monopoly-played": { src: "/sounds/monopoly_played.mp3", contact: 92, slices: [] },
	"bank-traded": {
		src: "/sounds/bank_traded.mp3",
		contact: 25,
		slices: [
			{ start: 0.07, duration: 0.527 },
			{ start: 0.638, duration: 0.526 },
		],
	},
	"trade-offered": { src: "/sounds/trade_offered.mp3", contact: 8, slices: [] },
	"trade-proposed": { src: "/sounds/trade_proposed.mp3", contact: 34, slices: [] },
	"trade-accepted": { src: "/sounds/trade_accepted.mp3", contact: 8, slices: [] },
	"trade-declined": { src: "/sounds/trade_declined.mp3", contact: 9, slices: [] },
	"trade-countered": { src: "/sounds/trade_countered.mp3", contact: 40, slices: [] },
	"trade-closed": { src: "/sounds/trade_closed.mp3", contact: 28, slices: [] },
	"trade-completed": { src: "/sounds/trade_completed.mp3", contact: 55, slices: [] },
	"turn-ended": {
		src: "/sounds/turn_ended.mp3",
		contact: 6,
		slices: [
			{ start: 0.066, duration: 0.319 },
			{ start: 0.419, duration: 0.321 },
			{ start: 0.773, duration: 0.322 },
		],
	},
	"award-earned": { src: "/sounds/award_earned.mp3", contact: 9, slices: [] },
	"game-won": { src: "/sounds/game_won.mp3", contact: 9, slices: [] },
	"game-started": { src: "/sounds/game_started.mp3", contact: 11, slices: [] },
	"your-turn": { src: "/sounds/your_turn.mp3", contact: 9, slices: [] },
	"timer-ending": { src: "/sounds/timer_ending.mp3", contact: 8, slices: [] },
	"card-landed": {
		src: "/sounds/card_landed.mp3",
		contact: 17,
		slices: [
			{ start: 0.069, duration: 0.171 },
			{ start: 0.279, duration: 0.171 },
			{ start: 0.489, duration: 0.171 },
			{ start: 0.698, duration: 0.171 },
			{ start: 0.909, duration: 0.171 },
			{ start: 1.119, duration: 0.171 },
			{ start: 1.329, duration: 0.171 },
			{ start: 1.539, duration: 0.17 },
		],
	},
} as const
