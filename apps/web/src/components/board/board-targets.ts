import type { Board, HexId } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { BoardTargets } from "../../app/refs"
import { type BoardAttempt, targetId, targetOf } from "../../app/table/board-attempt"
import { targetsOf, type Screen } from "../../app/table/screen"
import { boardView, edgeEnds, hexCenter, middle, vertexPoint } from "../../canvas/board-geometry"
import { cn } from "../../lib/cn"
import { hexName } from "./board"

type Target = ReturnType<typeof targetOf>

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

const names = { settlement: "Settlement", city: "City", road: "Road", hex: "Robber" } as const

const area = cva("group absolute cursor-pointer focus-visible:outline-none", {
	variants: {
		kind: {
			settlement: "rounded-full",
			city: "rounded-full",
			hex: "rounded-full",
			road: "clip-edge",
		},
	},
})

const mark = cva(
	"absolute inset-0 m-auto animate-mark border-3 transition-transform duration-160 ease-out group-hover:scale-125 group-focus-visible:scale-125 group-focus-visible:outline-3 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus group-active:scale-95",
	{
		variants: {
			kind: {
				settlement:
					"size-5/12 rounded-full border-main bg-white shadow-mark group-hover:bg-lit group-focus-visible:bg-lit",
				city: "size-5/12 rounded-full border-main bg-white shadow-mark group-hover:bg-lit group-focus-visible:bg-lit",
				road: "h-1/5 w-7/12 rounded-sm border-main bg-white shadow-mark group-hover:bg-lit group-focus-visible:bg-lit",
				hex: "size-9/12 rounded-full border-dashed border-robber bg-robber/20 group-hover:bg-robber/50 group-focus-visible:bg-robber/50",
			},
		},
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

const targetButton = (board: Board, attempt: BoardAttempt, h: Html.H<Message>) => {
	const target = targetOf(attempt)
	const { x, y, angle } = placeOf(board, target)
	const { width, height } = areas[target.kind]
	const id = targetId(attempt)

	return h.button
		.key(id)
		.id(`target-${id}`)
		.attr("type", "button")
		.attr("aria-label", targetLabel(board)(target))
		.class(area({ kind: target.kind }))
		.style({
			left: percent(x - boardView.x, boardView.width),
			top: percent(y - boardView.y, boardView.height),
			width: percent(width, boardView.width),
			height: percent(height, boardView.height),
			transform: `translate(-50%, -50%) rotate(${angle}rad)`,
		})
		.on("click", Message.AttemptedPlacement({ attempt }))
		.children(h.span.class(mark({ kind: target.kind })).attr("aria-hidden", "true"))
}

type BoardTargetsInput = {
	readonly screen: Screen
	readonly h: Html.H<Message>
}

/** The legal places as buttons over the board. Each sends the attempt of the view it was drawn for. */
export const boardTargets = ({ screen, h }: BoardTargetsInput) => {
	const targets = targetsOf(screen)

	return h.div
		.ref(BoardTargets)
		.id("board-targets")
		.attr("role", "group")
		.attr("aria-label", "Places you can choose")
		.attr("tabindex", String(-1))
		.class(
			cn(
				"absolute inset-0 rounded-lg focus-visible:outline-3 focus-visible:outline-focus",
				targets.length === 0 && "pointer-events-none",
			),
		)
		.children(Array.map(targets, attempt => targetButton(screen.table.board, attempt, h)))
}
