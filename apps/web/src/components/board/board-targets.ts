import type { PublicSeat } from "@settle/game-engine"
import type { Board, HexId } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option, Result } from "effect"
import { Message } from "../../app/message"
import { BoardTargets } from "../../app/refs"
import { type BoardAttempt, targetId, targetOf } from "../../app/table/board-attempt"
import { marksOnHover, targetsOf, type Screen, type Table } from "../../app/table/screen"
import { boardView, edgeEnds, hexCenter, middle, vertexPoint } from "../../canvas/board-geometry"
import { pieceArt } from "../../canvas/solids"
import { robberPreview } from "../../canvas/svg-board"
import { cn } from "../../lib/cn"
import { pressable } from "../ui/pressable"
import { focusRing, paper } from "../ui/styles"
import { hexName } from "./board"

type Target = ReturnType<typeof targetOf>

type SeatColor = PublicSeat["color"]

type TargetAreaSize = { readonly width: number; readonly height: number }

/**
 * Each target's clickable area in board units. Neighbouring vertices are 58
 * units apart, so vertex areas just fail to touch. A road's area is a
 * hexagon with its points on the edge's two ends, so roads that meet share no
 * area.
 */
const areas = {
	settlement: { width: 56, height: 56 },
	city: { width: 56, height: 56 },
	road: { width: 58, height: 56 },
	hex: { width: 84, height: 84 },
} as const satisfies {
	readonly [Kind in Target["kind"]]: TargetAreaSize
}

/** A vertex's area among roads. It is smaller, so the road between two open vertices keeps its middle. */
const smallVertex: TargetAreaSize = { width: 40, height: 40 }

/**
 * A road's area once a place is picked. Every area is smaller then, so a tap
 * in the middle of a hex lets go of the place and does not pick another.
 */
const slimRoad: TargetAreaSize = { width: 58, height: 30 }

const names = { settlement: "Settlement", city: "City", road: "Road", hex: "Robber" } as const

const area = cva("group absolute cursor-pointer focus-visible:outline-none", {
	variants: {
		kind: {
			settlement: "rounded-full",
			city: "rounded-full",
			// The picked tile lies over the halos beside it.
			hex: "rounded-full hover:z-1 focus-visible:z-1 active:z-1",
			road: "clip-edge",
		},
	},
})

/** Faint enough to read the board through, until the pointer or the focus picks it. */
const pieceMark = "border-white bg-white/45 shadow-mark"

/** The seat's paint, which fills the mark the player is about to press. */
const pickedFill = cva("", {
	variants: {
		color: {
			red: "group-hover:bg-seat-red group-focus-visible:bg-seat-red",
			blue: "group-hover:bg-seat-blue group-focus-visible:bg-seat-blue",
			orange: "group-hover:bg-seat-orange group-focus-visible:bg-seat-orange",
			white: "group-hover:bg-seat-white group-focus-visible:bg-seat-white",
		} satisfies { readonly [Name in SeatColor]: string },
		tapped: { true: "scale-125", false: "" },
	},
	compoundVariants: [
		{ tapped: true, color: "red", class: "bg-seat-red" },
		{ tapped: true, color: "blue", class: "bg-seat-blue" },
		{ tapped: true, color: "orange", class: "bg-seat-orange" },
		{ tapped: true, color: "white", class: "bg-seat-white" },
	],
})

const vertexMark = cn("rounded-full", pieceMark)

const mark = cva(
	"absolute inset-0 m-auto border-2 transition-mark duration-160 ease-out group-hover:scale-125 group-focus-visible:scale-125 group-focus-visible:outline-3 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus group-active:scale-95",
	{
		variants: {
			kind: {
				settlement: vertexMark,
				city: vertexMark,
				road: cn("w-6/12 rounded-sm", pieceMark),
				// A halo around the number, which gives way to the robber itself.
				hex: "size-5/8 rounded-full border-3 phone:border-2 border-white shadow-mark group-hover:opacity-0 group-focus-visible:opacity-0 group-active:opacity-0",
			},
			/** Whether its area is the smaller one. The mark is as large either way. */
			small: { true: "", false: "" },
			/** Whether it waits for the pointer. */
			onHover: {
				true: "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
				false: "animate-mark",
			},
		},
		compoundVariants: [
			{ kind: ["settlement", "city"], small: false, class: "size-4/12" },
			{ kind: ["settlement", "city"], small: true, class: "size-6/12" },
			{ kind: "road", small: false, class: "h-1/6" },
			{ kind: "road", small: true, class: "h-5/16" },
		],
	},
)

// Engine targets belong to the board they were drawn for; a missing ID means mismatched projections.
const hexOf = (board: Board, id: HexId) =>
	Option.getOrThrow(Array.findFirst(board.hexes, hex => hex.id === id))

/** A target's centre in board units, and its angle: a road lies along its edge. */
const placeOf = (board: Board, target: Target) => {
	switch (target.kind) {
		case "hex":
			return { ...hexCenter(hexOf(board, target.hex)), angle: 0 }
		case "road": {
			const ends = edgeEnds(board, target.edge)
			const [a, b] = ends

			return { ...middle(ends), angle: Math.atan2(b.y - a.y, b.x - a.x) }
		}

		default:
			return { ...vertexPoint(board, target.vertex), angle: 0 }
	}
}

/** What a target is for and the terrain beside it, such as `Settlement: forest 8, hills 5`. */
export const targetLabel = (board: Board) => (target: Target) => {
	const beside = Array.filter(board.hexes, hex =>
		target.kind === "hex"
			? hex.id === target.hex
			: target.kind === "road"
				? hex.edges.includes(target.edge)
				: hex.vertices.includes(target.vertex),
	)

	return `${names[target.kind]}: ${Array.join(Array.map(beside, hexName), ", ")}`
}

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`

const isRoad = (attempt: BoardAttempt) => targetOf(attempt).kind === "road"

type TargetInput = {
	readonly board: Board
	readonly attempt: BoardAttempt
	/** Whether the places offered are for roads and for other pieces at once. */
	readonly mixed: boolean
	readonly onHover: boolean
	/** Whether a finger's first tap only picks the place. */
	readonly previews: boolean
	/** Whether a first tap picked it. */
	readonly tapped: boolean
	/** Whether a first tap picked any place. */
	readonly picking: boolean
	/** The paint of the seat that places. */
	readonly color: SeatColor
	readonly h: Html.H<Message>
}

const targetButton = ({
	board,
	attempt,
	mixed,
	onHover,
	previews,
	tapped,
	picking,
	color,
	h,
}: TargetInput) => {
	const target = targetOf(attempt)
	const isRoad = target.kind === "road"
	const small = picking || (mixed && !isRoad)
	const { x, y, angle } = placeOf(board, target)

	const { width, height } =
		!small || target.kind === "hex" ? areas[target.kind] : isRoad ? slimRoad : smallVertex

	const id = targetId(attempt)

	return pressable({
		element: h.button
			.key(id)
			.id(`target-${id}`)
			.attr("aria-label", targetLabel(board)(target))
			// The piece buttons are the way in by keyboard, so Tab does not walk places nobody asked for.
			.attr("tabindex", onHover ? "-1" : "0")
			.class(area({ kind: target.kind }))
			.style({
				left: percent(x - boardView.x, boardView.width),
				top: percent(y - boardView.y, boardView.height),
				width: percent(width, boardView.width),
				height: percent(height, boardView.height),
				transform: `translate(-50%, -50%) rotate(${angle}rad)`,
			}),
		// A finger cannot hover and covers what it presses, so its first tap shows what it would build, and where.
		disabled: false,
		onPress: ({ pointerType }) =>
			previews && !tapped && pointerType === "touch"
				? Message.TappedPlace({ id })
				: Message.AttemptedPlacement({ attempt }),
	}).children(
		h.span
			.class(
				cn(
					mark({ kind: target.kind, small, onHover: onHover && !tapped }),
					target.kind !== "hex" && pickedFill({ color, tapped }),
				),
			)
			.attr("aria-hidden", "true"),
		...(target.kind === "hex"
			? [
					h.span
						.class(
							cn(
								"pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-160 ease-out group-hover:opacity-90 group-focus-visible:opacity-90 group-active:opacity-90",
							),
						)
						.children(robberPreview(h, width)),
				]
			: []),
	)
}

type BubbleInput = {
	readonly table: Table
	readonly attempt: BoardAttempt
	readonly h: Html.H<Message>
}

const ownColor = ({ view: { own, seats } }: Table) =>
	Option.getOrThrow(
		// A view always seats its viewer.
		Array.findFirst<Pick<PublicSeat, "id" | "color">>(seats, ({ id }) => id === own.id),
	).color

/** The piece a second tap builds, over the place the first one picked. A tap on it builds too. */
const pieceBubble = ({ table, attempt, h }: BubbleInput) => {
	const target = targetOf(attempt)

	// The robber is never offered this way.
	if (target.kind === "hex") return []
	const { x, y } = placeOf(table.board, target)
	// A phone on its side has no room over the board, so the bubble hangs under the top places.
	const hangs = y - boardView.y < boardView.height / 4

	return [
		h.div
			.key(`bubble-${targetId(attempt)}`)
			.class(
				cn(
					"pointer-events-none absolute -translate-x-1/2 -translate-y-full pb-6",
					hangs && "lying:translate-y-0 lying:pt-6 lying:pb-0",
				),
			)
			.style({
				left: percent(x - boardView.x, boardView.width),
				top: percent(y - boardView.y, boardView.height),
			})
			.children(
				pressable({
					element: h.button
						.id("build-here")
						.attr("aria-label", `Build a ${target.kind} here`)
						.class(
							cn(
								paper,
								focusRing,
								"pointer-events-auto relative bubble-tail block origin-bottom animate-bubble p-1.5 transition-press duration-160 ease-out active:scale-95",
								hangs && "lying:bubble-tail-up lying:origin-top",
							),
						),
					disabled: false,
					onPress: Message.AttemptedPlacement({ attempt }),
				}).children(
					h.span.class(cn("block h-13 w-14")).children(pieceArt(h, target.kind, ownColor(table))),
				),
			),
	]
}

type BoardTargetsInput = {
	readonly screen: Screen
	readonly h: Html.H<Message>
}

/** The legal places as buttons over the board. Each sends the attempt of the view it was drawn for. */
export const boardTargets = ({ screen, h }: BoardTargetsInput) => {
	// A later button lies over an earlier one, so a vertex wins where it meets a road.
	const [roads, others] = Array.partition(targetsOf(screen), attempt =>
		isRoad(attempt) ? Result.succeed(attempt) : Result.fail(attempt),
	)

	const targets = [...roads, ...others]
	const mixed = roads.length > 0 && others.length > 0
	const onHover = marksOnHover(screen)
	// A placement at the start decides the game, and its places lie closest together.
	const previews = onHover || screen.table.kind === "setup"

	const picked = Array.filter(
		targets,
		attempt => previews && Option.contains(screen.ui.tapped, targetId(attempt)),
	)

	return h.div
		.ref(BoardTargets)
		.id("board-targets")
		.attr("role", "group")
		.attr("aria-label", "Places you can choose")
		.attr("tabindex", String(-1))
		.attr("data-marks", onHover ? "hover" : "shown")
		.class(
			cn(
				"absolute inset-0 rounded-lg focus-visible:outline-3 focus-visible:outline-focus",
				targets.length === 0 && "pointer-events-none",
			),
		)
		.children(
			// A tap beside every place lets go of the picked one. A touch browser hands a tap to the nearest
			// control, so this has to be one, or the tap would build on the place beside it.
			...Array.map(picked, () =>
				pressable({
					element: h.button
						.key("aside")
						.attr("data-slot", "aside")
						.attr("aria-label", "Let go of the place")
						.attr("tabindex", "-1")
						.class(cn("absolute inset-0 cursor-default")),
					disabled: false,
					onPress: Message.TappedAside(),
				}),
			),
			...Array.map(targets, attempt =>
				targetButton({
					board: screen.table.board,
					attempt,
					mixed,
					onHover,
					previews,
					tapped: picked.includes(attempt),
					picking: picked.length > 0,
					color: ownColor(screen.table),
					h,
				}),
			),
			...Array.flatMap(picked, attempt => pieceBubble({ table: screen.table, attempt, h })),
		)
}
