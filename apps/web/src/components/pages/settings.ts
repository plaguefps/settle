import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { friendlyPoints, pileSize, ruleLimits } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { RoomSettings, standardSettings, turnSecondsLimit } from "@settle/protocol"
import { Array, Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { Slider, Switch } from "effect/ui/kit"
import { Message, type SliderSetting, type SwitchSetting } from "../../app/message"
import { robber, type SeatColor, seatPaint, settlement } from "../../canvas/solids"
import { cn } from "../../lib/cn"
import { glyph } from "../ui/glyph"
import { cardPile } from "../ui/pile"
import { cardFace, countChip, focusRing, note } from "../ui/styles"

/** Whether these are the rules a new room starts with. */
export const isStandard = (settings: RoomSettings) =>
	Schema.toEquivalence(RoomSettings)(settings, standardSettings)

type SettingsInput = {
	readonly settings: RoomSettings
	/** The host changes the settings, or waits for the room to be back. Everyone else reads them. */
	readonly access: "change" | "wait" | "read"
	/** The sliders whose touch the browser took, until they let go of it. */
	readonly cancelled: ReadonlyArray<SliderSetting>
	readonly h: Html.H<Message>
}

const tile = cn(
	"flex flex-col rounded-3xl bg-paper px-4.5 pt-3 pb-3.5 text-ink shadow-paper phone:col-span-full phone:px-3.5",
)

const title = cn("text-18 font-bold")

/** What a setting is now. */
const said = cn("text-24 font-extrabold whitespace-nowrap tabular-nums")

const picture = cn("relative mt-1 h-26")

type NumberRow = {
	readonly id: string
	readonly name: string
	readonly unit: string
	readonly range: { readonly minimum: number; readonly maximum: number; readonly step: number }
	/** How far Page Up and Page Down go. */
	readonly large: number
}

/** The settings a slider sets: what each is called, and how far it goes. */
const numbers = {
	pointsToWin: {
		id: "points-to-win",
		name: "Points to win",
		unit: "points",
		range: { ...ruleLimits.pointsToWin, step: 1 },
		large: 3,
	},
	turnSeconds: {
		id: "turn-timer",
		name: "Turn timer",
		unit: "seconds",
		range: turnSecondsLimit,
		large: 30,
	},
	cardLimit: {
		id: "card-limit",
		name: "Card limit",
		unit: "cards",
		range: { ...ruleLimits.cardLimit, step: 1 },
		large: 5,
	},
} as const satisfies { readonly [Name in SliderSetting]: NumberRow }

type NumberInput = SettingsInput & { readonly setting: SliderSetting }

const words = ({ settings, setting }: Pick<NumberInput, "settings" | "setting">) =>
	`${settings[setting]} ${numbers[setting].unit}`

const heading = ({ settings, setting, h }: NumberInput) =>
	h.div
		.class(cn("flex items-baseline justify-between gap-3"))
		.children(
			h.h2.id(`${numbers[setting].id}-name`).class(title).children(numbers[setting].name),
			h.span.attr("data-slot", "setting").class(said).children(words({ settings, setting })),
		)

type SliderParts = Parameters<Parameters<typeof Slider>[1]["view"]>[0]

type SettingSliderInput = NumberInput & {
	/** `control` goes round the track. It is given with the way it lets go of a touch that scrolls. */
	readonly view: (
		parts: SliderParts,
		control: ReturnType<SliderParts["control"]>,
		input: Html.VoidElement<Message, never, Html.EventsOf<"input">, HTMLInputElement, "input">,
	) => View.Content<Message>
}

/** Reports that a slider let go of a touch the browser took, whether or not that touch had moved it. */
export const SettleSlider = Mount.make("SettleSlider", {}, (_node: HTMLElement) =>
	Effect.succeed(true),
)

/** A slider for one setting. The room hears of a new value once the host lets go of it. */
const settingSlider = ({ settings, setting, access, cancelled, view, h }: SettingSliderInput) => {
	const { id, range, large } = numbers[setting]

	const at = (value: number | ReadonlyArray<number>) => ({
		setting,
		value: Array.ensure(value)[0] ?? settings[setting],
	})

	const input = h.input
		.id(id)
		.attr("aria-labelledby", `${id}-name`)
		.attr("aria-describedby", `${id}-note`)
		.attr("aria-valuetext", words({ settings, setting }))

	return Slider(h, {
		key: id,
		props: {
			value: settings[setting],
			min: range.minimum,
			max: range.maximum,
			step: range.step,
			largeStep: large,
			disabled: access !== "change",
		},
		onEmit: {
			Moved: ({ value }) => Message.MovedSlider(at(value)),
			Committed: ({ value }) => Message.ReleasedSlider(at(value)),
		},
		view: parts =>
			view(
				parts,
				parts.control(h.div).on("pointercancel", Message.CancelledSlider({ setting })),
				// The drag of a touch that was taken is over once the slider says so.
				cancelled.includes(setting) && !parts.dragging
					? input.onMount(SettleSlider().pipe(Mount.map(() => Message.SettledSlider({ setting }))))
					: input,
			),
	})
}

const knobRing = cn("has-focus-visible:outline-3 has-focus-visible:outline-offset-3 outline-focus")

/** A groove in the table with a painted knob in it. */
const grooveSlider = (input: NumberInput) =>
	input.access === "read"
		? []
		: [
				settingSlider({
					...input,
					view: (parts, control, knob) =>
						control
							.class(
								cn(
									"flex h-11 cursor-pointer touch-pan-y items-center px-3.5 data-disabled:opacity-60",
								),
							)
							.children(
								parts
									.track(input.h.div)
									.class(
										cn(
											"relative h-3 flex-1 before:absolute before:-inset-x-3.5 before:inset-y-0 before:rounded-lg before:bg-groove",
										),
									)
									.children(
										parts
											.indicator(input.h.div)
											.class(cn("absolute inset-y-0 groove-paint rounded-lg bg-ink")),
										parts
											.thumb({ element: input.h.div, input: knob })
											.class(
												cn(
													knobRing,
													"absolute top-1/2 groove-knob size-7 rounded-lg border-3 border-paper bg-main shadow-knob transition-press duration-120 ease-out data-dragging:scale-110",
												),
											),
									),
							),
				}),
			]

const settingNote = (h: Html.H<Message>, id: string, text: string) =>
	h.p.id(`${id}-note`).class(cn(note, "mt-auto pt-1.5 text-15 text-pretty")).children(text)

/** The most points settlements and cities give: five of one and four of the other. */
const mostBuilt = 13

const pointsNote = ({ pointsToWin, friendlyRobber }: RoomSettings) => {
	if (pointsToWin > mostBuilt)
		return "More than buildings can give: it takes an award or a victory point card."

	if (pointsToWin <= friendlyPoints && friendlyRobber)
		return "With the friendly robber on, nobody can be robbed in a game to 3."

	return pointsToWin === standardSettings.pointsToWin
		? "The usual game."
		: pointsToWin < standardSettings.pointsToWin
			? "A shorter game than usual."
			: "A longer game than usual."
}

const pegs = ({ settings: { pointsToWin }, h }: SettingsInput) =>
	h.div
		.attr("aria-hidden", "true")
		.class(cn("grid grid-cols-12"))
		.children(
			...Array.map(
				Array.range(ruleLimits.pointsToWin.minimum, ruleLimits.pointsToWin.maximum),
				points =>
					h.span
						.key(String(points))
						.class(
							cn(
								"mx-0.75 grid h-18 place-items-center rounded-lg text-22 font-bold tabular-nums transition-transform duration-160 ease-out phone:mx-px phone:h-11 phone:rounded-md phone:text-14",
								points > pointsToWin
									? "bg-peg text-soft"
									: cn("text-white", points > mostBuilt ? "bg-plaque" : "bg-lumber"),
								points === pointsToWin &&
									"z-1 -translate-y-2 scale-110 text-26 font-black shadow-peg phone:text-16",
							),
						)
						.children(String(points)),
			),
		)

const pointsTile = (input: SettingsInput) => {
	const { settings, access, h } = input

	return h.div.class(cn(tile, "col-span-8")).children(
		heading({ ...input, setting: "pointsToWin" }),
		h.div.class(cn("relative my-auto phone:mt-5 phone:mb-3")).children(
			pegs(input),
			...(access === "read"
				? []
				: [
						settingSlider({
							...input,
							setting: "pointsToWin",
							view: (parts, control, knob) =>
								control
									.class(
										cn(
											"absolute inset-x-0 -inset-y-2 z-2 flex cursor-pointer touch-pan-y peg-control",
										),
									)
									.children(
										parts
											.track(h.div)
											.class(cn("relative flex-1"))
											.children(
												parts
													.thumb({ element: h.div, input: knob })
													.class(cn(knobRing, "absolute inset-y-0 peg-thumb rounded-lg")),
											),
									),
						}),
					]),
		),
		settingNote(h, numbers.pointsToWin.id, pointsNote(settings)),
	)
}

const timerTile = (input: SettingsInput) => {
	const { settings, access, h } = input
	const { minimum, maximum } = turnSecondsLimit

	return h.div.class(cn(tile, "col-span-4")).children(
		heading({ ...input, setting: "turnSeconds" }),
		h.div
			.attr("aria-hidden", "true")
			.class(
				cn(
					"mx-auto mt-1 mb-2 size-21 rounded-full border-6 border-paper wedge shadow-knob phone:size-20",
				),
			)
			.style({ "--left": `${(settings.turnSeconds / maximum) * 100}%` }),
		...grooveSlider({ ...input, setting: "turnSeconds" }),
		...(access === "read"
			? []
			: [
					h.div
						.attr("aria-hidden", "true")
						.class(cn("-mt-1.5 flex justify-between text-14 font-semibold text-soft tabular-nums"))
						.children(h.span.children(String(minimum)), h.span.children(String(maximum))),
				]),
		settingNote(
			h,
			numbers.turnSeconds.id,
			"Some actions add 15 seconds, up to 30 above the timer.",
		),
	)
}

const cardsTile = (input: SettingsInput) => {
	const {
		settings: { cardLimit },
		h,
	} = input

	return h.div.class(cn(tile, "col-span-4")).children(
		heading({ ...input, setting: "cardLimit" }),
		h.div
			.attr("aria-hidden", "true")
			.class(picture)
			.style({ "--limit": String(cardLimit) })
			.children(
				...Array.makeBy(ruleLimits.cardLimit.maximum, index => {
					const resource = Array.getUnsafe(Resource.literals, index % Resource.literals.length)

					return h.span
						.key(String(index))
						.class(
							cn(
								cardFace({ resource }),
								"absolute top-4 limit-fan grid aspect-card h-14.5 place-items-center rounded-md border-2 border-paper p-0.5 shadow-card",
								index >= cardLimit && "opacity-0",
							),
						)
						.style({ "--index": String(index) })
						.children(glyph(h, resource))
				}),
			),
		...grooveSlider({ ...input, setting: "cardLimit" }),
		settingNote(
			h,
			numbers.cardLimit.id,
			`When a 7 is rolled, anyone with ${cardLimit + 1} or more discards half.`,
		),
	)
}

type SwitchRow = {
	readonly id: string
	readonly name: string
	readonly on: string
	readonly off: string
}

/** The settings a switch turns on: what each is called, and what it means on and off. */
const flags = {
	friendlyRobber: {
		id: "friendly-robber",
		name: "Friendly robber",
		on: "The robber keeps off the tiles of players with fewer than 3 points.",
		off: "The robber can go to anyone's tiles.",
	},
	bankHidden: {
		id: "hide-bank-cards",
		name: "Hide bank cards",
		on: "Nobody sees how many cards the bank has left, only how thick its piles are.",
		off: "Everyone sees how many cards the bank has left.",
	},
} as const satisfies { readonly [Name in SwitchSetting]: SwitchRow }

type FlagInput = SettingsInput & { readonly setting: SwitchSetting }

const flagRow = ({ settings, setting, access, h }: FlagInput) => {
	const { id, name } = flags[setting]
	const row = cn("flex min-h-11 w-full items-center justify-between gap-3 text-left")

	return access === "read"
		? h.div.class(row).children(
				h.h2.class(title).children(name),
				h.span
					.attr("data-slot", "setting")
					.class(said)
					.children(settings[setting] ? "On" : "Off"),
			)
		: Switch(h, {
				// It keeps the focus while the room is away.
				props: { checked: settings[setting], readOnly: access === "wait" },
				onToggle: ({ checked }) => Message.ToggledSetting({ setting, on: checked }),
				view: parts =>
					h.h2.children(
						parts
							.root(h.button)
							.id(id)
							.attr("aria-describedby", `${id}-note`)
							.class(cn(row, focusRing, title, "group rounded-lg data-readonly:opacity-60"))
							.children(
								name,
								h.span
									.class(
										cn(
											"flex h-8 w-13.5 flex-none rounded-xl bg-groove-low p-1 transition-colors duration-140 group-data-checked:bg-lumber",
										),
									)
									.children(
										parts
											.thumb(h.span)
											.class(
												cn(
													"size-6 rounded-lg bg-paper shadow-dot transition-transform duration-180 ease-out data-checked:translate-x-5.5",
												),
											),
									),
							),
					),
			})
}

const flagNote = ({ settings, setting, h }: FlagInput) => {
	const { id, on, off } = flags[setting]

	return settingNote(h, id, settings[setting] ? on : off)
}

type HouseInput = {
	readonly x: number
	readonly color: SeatColor
	readonly points: string
	readonly h: Html.H<Message>
}

const house = ({ x, color, points, h }: HouseInput) => {
	const { shadow, body } = settlement(h, { x: 0, y: 0 }, seatPaint[color])

	return h.g
		.attrs({ transform: `translate(${x} 0)` })
		.children(
			h.g.attrs({ transform: "translate(0 70) scale(1.3)" }).children(...shadow, ...body),
			h.svgText
				.attrs({ y: "101", "text-anchor": "middle" })
				.class(cn("fill-soft text-14 font-bold"))
				.children(points),
		)
}

const robberTile = (input: SettingsInput) => {
	const {
		settings: { friendlyRobber },
		h,
	} = input

	return h.div.class(cn(tile, "col-span-4")).children(
		flagRow({ ...input, setting: "friendlyRobber" }),
		h.div
			.attr("aria-hidden", "true")
			.attr("data-friendly", String(friendlyRobber))
			.class(picture)
			.children(
				h.svg
					.attrs({ viewBox: "0 0 290 104" })
					.class(cn("mx-auto h-full max-w-full overflow-visible"))
					.children(
						house({ x: 104, color: "blue", points: "2 points", h }),
						house({ x: 254, color: "orange", points: "3 points", h }),
						h.svgText
							.attrs({ x: "104", y: "26", "text-anchor": "middle" })
							.class(
								cn(
									"fill-gain text-14 font-extrabold transition-opacity duration-160",
									!friendlyRobber && "opacity-0",
								),
							)
							.children("Safe"),
						h.g
							.class(cn("robber-spot"))
							.children(
								h.g
									.attrs({ transform: "translate(0 72) scale(1.25)" })
									.children(...robber(h, { x: 0, y: 0 })),
							),
					),
			),
		flagNote({ ...input, setting: "friendlyRobber" }),
	)
}

/** What a bank might hold, for the picture. */
const sampleBank = { lumber: 14, wool: 4, grain: 17, brick: 9, ore: 12 } as const satisfies Record<
	Resource,
	number
>

const bankTile = (input: SettingsInput) => {
	const {
		settings: { bankHidden },
		h,
	} = input

	return h.div.class(cn(tile, "col-span-4")).children(
		flagRow({ ...input, setting: "bankHidden" }),
		h.div
			.attr("aria-hidden", "true")
			.style({ "--step": "3.5px" })
			.class(cn(picture, "flex justify-center gap-1 pt-2.5"))
			.children(
				...Array.map(Resource.literals, resource =>
					h.span.key(resource).children(
						cardPile({
							size: pileSize({ pile: resource, count: sampleBank[resource] }),
							format: "aspect-card h-17 rounded-lg",
							paint: cardFace({ resource }),
							children: [
								glyph(h, resource),
								...(bankHidden
									? []
									: [
											h.span
												.class(cn(countChip, "absolute -top-2.5 -right-1.25 h-6.5 min-w-7 text-15"))
												.children(String(sampleBank[resource])),
										]),
							],
							h,
						}),
					),
				),
			),
		flagNote({ ...input, setting: "bankHidden" }),
	)
}

/** The rules of the game to come, each as the pieces it is played with. The host changes them here. */
export const settingTiles = (input: SettingsInput) =>
	input.h.section
		.attr("aria-label", "Rules")
		.class(cn("grid grid-cols-12 gap-4"))
		.children(
			pointsTile(input),
			timerTile(input),
			cardsTile(input),
			robberTile(input),
			bankTile(input),
		)
