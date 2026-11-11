import type { HtmlBuilder } from "foldkit/html"
import { SetupAttempt, type SetupView } from "@settle/game-engine"
import { type Board, Resource } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { Message, type Model } from "./main"

const attemptsEqual = Schema.toEquivalence(SetupAttempt)

export const placementChoices = ({
	board,
	setup,
}: {
	readonly board: Board
	readonly setup: SetupView
}) => {
	const progress = setup.progress

	if (progress.kind === "complete") return []

	const targets =
		progress.kind === "settlement"
			? Array.map(progress.legalVertices, vertex => ({ kind: "settlement" as const, vertex }))
			: Array.map(progress.legalEdges, edge => ({ kind: "road" as const, edge }))

	return Array.map(targets, placement => {
		const settlement = placement.kind === "settlement"
		const id = settlement ? placement.vertex : placement.edge

		const marker = settlement
			? `V${Option.getOrThrow(Array.findFirstIndex(board.vertices, item => item.id === id)) + 1}`
			: `E${Option.getOrThrow(Array.findFirstIndex(board.edges, item => item.id === id)) + 1}`

		const adjacent = Array.filter(board.hexes, hex =>
			settlement
				? Array.some(hex.vertices, vertex => vertex === id)
				: Array.some(hex.edges, edge => edge === id),
		)

		return {
			attempt: {
				expected: progress.expected,
				seat: progress.seat,
				placement,
			} satisfies SetupAttempt,
			id,
			label: `${marker} (${id}) · ${Array.join(
				Array.map(adjacent, hex =>
					hex.face.terrain === "desert" ? "desert" : `${hex.face.terrain} ${hex.face.number}`,
				),
				", ",
			)}`,
		}
	})
}

export const setupControls = ({
	model,
	setup,
	h,
}: {
	readonly model: Model
	readonly setup: SetupView
	readonly h: HtmlBuilder<Message>
}) => {
	const choices = placementChoices({ board: model.setup.board, setup })

	const chosen = Option.filter(model.selectedAttempt, selected =>
		Array.some(choices, choice => attemptsEqual(choice.attempt, selected)),
	)

	const progress = setup.progress

	const active =
		progress.kind === "complete"
			? Option.none()
			: Array.findFirst(setup.seats, seat => seat.id === progress.seat)

	const instruction =
		progress.kind === "complete"
			? "Setup complete. This demo stops after initial placement."
			: `Seat ${progress.seat} (${Option.getOrThrow(active).color}), round ${progress.round} of 2. Place a ${progress.kind}${progress.kind === "road" ? " touching your new settlement" : " at a marked vertex"}.`

	return h.aside(
		[h.Class("setup-controls"), h.AriaLabel("Setup controls")],
		[
			h.p(
				[
					h.Id("setup-status"),
					h.Tabindex(-1),
					h.AriaLive("polite"),
					h.AriaAtomic(true),
					h.Class("setup-status"),
				],
				[instruction, ...Option.toArray(Option.map(model.placementError, error => ` ${error}`))],
			),
			h.div(
				[h.Class("setup-options")],
				[
					h.label([h.For("seat-count")], ["Seats (changing restarts setup)"]),
					h.select(
						[
							h.Id("seat-count"),
							h.Value(String(model.setup.seatCount)),
							h.OnChange(value => Message.SelectedSeatCount({ seatCount: value === "4" ? 4 : 3 })),
						],
						[
							h.option([h.Value("3")], ["3 seats · A red, B blue, C orange"]),
							h.option([h.Value("4")], ["4 seats · A red, B blue, C orange, D white"]),
						],
					),
					h.button([h.OnClick(Message.ClickedRestart()), h.Class("restart")], ["Restart setup"]),
					h.p([], ["Restart keeps this board and seat count. New board keeps the seat count."]),
				],
			),
			...(progress.kind === "complete"
				? []
				: [
						h.div(
							[h.Class("placement-controls")],
							[
								h.label(
									[h.For("placement-target")],
									[
										`${progress.kind === "settlement" ? "Settlement" : "Road"} target for seat ${progress.seat}`,
									],
								),
								h.select(
									[
										h.Id("placement-target"),
										h.Value(
											Option.match(chosen, {
												onNone: () => "",
												onSome: attempt =>
													attempt.placement.kind === "settlement"
														? attempt.placement.vertex
														: attempt.placement.edge,
											}),
										),
										h.OnChange(value =>
											Message.SelectedTarget({
												attempt: Option.map(
													Array.findFirst(choices, choice => choice.id === value),
													choice => choice.attempt,
												),
											}),
										),
									],
									[
										h.option([h.Value("")], ["Choose a marked target"]),
										...Array.map(choices, choice => h.option([h.Value(choice.id)], [choice.label])),
									],
								),
								...Option.match(chosen, {
									onNone: () => [
										h.button([h.Disabled(true), h.Class("new-board")], [`Place ${progress.kind}`]),
									],
									onSome: attempt => [
										h.button(
											[h.Class("new-board"), h.OnClick(Message.AttemptedPlacement({ attempt }))],
											[`Place ${progress.kind}`],
										),
									],
								}),
								h.p(
									[],
									[
										"Click or tap a board marker, or choose a target here and confirm. Keyboard: arrows choose; Tab moves to Place; Enter or Space confirms.",
									],
								),
								h.p(
									[],
									[
										progress.round === 1
											? "Your first settlement grants no resources."
											: "Your second settlement grants adjacent resources immediately. Desert grants none.",
									],
								),
							],
						),
					]),
		],
	)
}

export const seatSummaries = ({
	setup,
	h,
}: {
	readonly setup: SetupView
	readonly h: HtmlBuilder<Message>
}) =>
	h.section(
		[h.Class("seat-summaries"), h.AriaLabel("Seats and initial resources")],
		Array.map(setup.seats, seat =>
			h.article(
				[h.Class("seat-summary"), h.AriaLabel(`Seat ${seat.id} (${seat.color})`)],
				[
					h.h2([], [`Seat ${seat.id} (${seat.color})`]),
					h.p(
						[h.Class("supply")],
						[
							`Supply remaining: ${seat.supply.settlements} settlements, ${seat.supply.roads} roads, ${seat.supply.cities} cities.`,
						],
					),
					h.h3([], ["Initial resources"]),
					h.dl(
						[],
						Array.flatMap(Resource.literals, resource => [
							h.dt([], [resource]),
							h.dd([], [String(seat.hand[resource])]),
						]),
					),
					h.p(
						[h.Class("owned-pieces")],
						[
							`Settlements: ${
								Array.join(
									Array.map(
										Array.filter(setup.settlements, piece => piece.seat === seat.id),
										piece => piece.vertex,
									),
									", ",
								) || "none"
							}. Roads: ${
								Array.join(
									Array.map(
										Array.filter(setup.roads, piece => piece.seat === seat.id),
										piece => piece.edge,
									),
									", ",
								) || "none"
							}.`,
						],
					),
				],
			),
		),
	)
