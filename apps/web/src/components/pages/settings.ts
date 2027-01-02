import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { friendlyPoints, pileSize, ruleLimits } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { type SeatColor, RoomSettings, standardSettings, turnSecondsLimit } from "@settle/protocol"
import { Array, Effect, Order, Record, Schema } from "effect"
import { Mount } from "effect/ui"
import { Slider, Switch } from "effect/ui/kit"
import { Message, type SliderSetting, type SwitchSetting } from "../../app/message"
import { robber, seatPaint, settlement } from "../../canvas/solids"
import { cn } from "../../lib/cn"
import { groove, knobRing, type SliderInput, type SliderParts, switchFace } from "../ui/controls"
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

/** A tile's name, and what its setting is now. */
const headingLine = cn("flex items-baseline justify-between gap-3")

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
		.class(headingLine)
		.children(
			h.h2.id(`${numbers[setting].id}-name`).class(title).children(numbers[setting].name),
			h.span.attr("data-slot", "setting").class(said).children(words({ settings, setting })),
		)

type SettingSliderInput = NumberInput & {
	/** `control` goes round the track. It is given with the way it lets go of a touch that scrolls. */
	readonly view: (
		parts: SliderParts,
		control: ReturnType<SliderParts["control"]>,
		input: SliderInput,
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

const grooveSlider = (input: NumberInput) =>
	input.access === "read"
		? []
		: [
				settingSlider({
					...input,
					view: (parts, control, knob) =>
						groove({
							parts,
							control: control.class(cn("touch-pan-y")),
							input: knob,
							h: input.h,
						}),
				}),
			]

type NoteInput = {
	readonly id: string
	readonly text: string
	/** Everything the note can say. It keeps the room of the longest, so no change moves the page. */
	readonly texts: ReadonlyArray<string>
	/** A note with another key fades in. */
	readonly key: string
	readonly h: Html.H<Message>
}

const longer = Order.mapInput(Order.Number, (text: string) => text.length)

const settingNote = ({ id, text, texts, key, h }: NoteInput) =>
	h.p
		.id(`${id}-note`)
		.attr("data-longest", Array.reduce(texts, text, Order.max(longer)))
		.class(cn(note, "mt-auto longest-note pt-1.5 text-15 text-pretty tabular-nums"))
		.children(
			h.span
				.key(key)
				.class(
					cn("col-start-1 row-start-1 transition-opacity duration-160 ease-out starting:opacity-0"),
				)
				.children(text),
		)

/** The most points settlements and cities give: five of one and four of the other. */
const mostBuilt = 13

const pointsNotes = {
	built: "More than buildings can give: it takes an award or a victory point card.",
	spared: "With the friendly robber on, nobody can be robbed in a game to 3.",
	usual: "The usual game.",
	shorter: "A shorter game than usual.",
	longer: "A longer game than usual.",
} as const

const pointsNote = ({ pointsToWin, friendlyRobber }: RoomSettings) => {
	if (pointsToWin > mostBuilt) return pointsNotes.built

	if (pointsToWin <= friendlyPoints && friendlyRobber) return pointsNotes.spared

	return pointsToWin === standardSettings.pointsToWin
		? pointsNotes.usual
		: pointsToWin < standardSettings.pointsToWin
			? pointsNotes.shorter
			: pointsNotes.longer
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
		settingNote({
			id: numbers.pointsToWin.id,
			text: pointsNote(settings),
			texts: Record.values(pointsNotes),
			key: pointsNote(settings),
			h,
		}),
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
		settingNote({
			id: numbers.turnSeconds.id,
			text: "Some actions add 15 seconds, up to 30 above the timer.",
			texts: [],
			key: "note",
			h,
		}),
	)
}

const cardsNote = (cardLimit: number) =>
	`When a 7 is rolled, anyone with ${cardLimit + 1} or more discards half.`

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
		settingNote({
			id: numbers.cardLimit.id,
			text: cardsNote(cardLimit),
			texts: [cardsNote(ruleLimits.cardLimit.maximum)],
			// Only its number changes, which should keep up with the slider.
			key: "note",
			h,
		}),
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

	return access === "read"
		? h.div.class(headingLine).children(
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
							// As tall as a finger needs, but its name is in line with those of the other tiles.
							.class(
								cn(
									focusRing,
									title,
									"group -mt-1 -mb-2.5 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left data-readonly:opacity-60",
								),
							)
							.children(name, switchFace(h, parts)),
					),
			})
}

const flagNote = ({ settings, setting, h }: FlagInput) => {
	const { id, on, off } = flags[setting]

	const text = settings[setting] ? on : off

	return settingNote({ id, text, texts: [on, off], key: text, h })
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
const sampleBank = { lumber: 14, brick: 9, wool: 4, grain: 17, ore: 12 } as const satisfies {
	readonly [Name in Resource]: number
}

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
								h.span
									.class(
										cn(
											countChip,
											"absolute -top-2.5 -right-1.25 h-6.5 min-w-7 text-15 transition-opacity duration-160 ease-out",
											bankHidden && "opacity-0",
										),
									)
									.children(String(sampleBank[resource])),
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
