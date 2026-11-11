import type { HtmlBuilder } from "foldkit/html"
import { BuildingCosts, projectGame, projectSetup } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { BoardAttempt } from "./board-renderer"
import { Message, current, type Model } from "./main"
import { sessionPieces, targetId, targetOf } from "./session-view"
import { placementChoices } from "./setup-view"

const equal = Schema.toEquivalence(BoardAttempt)

export const turnControls = ({
	model,
	h,
}: {
	readonly model: Model
	readonly h: HtmlBuilder<Message>
}) => {
	const state = current(model.session)
	const busy = Option.isSome(model.pendingBoard)
	const pieces = sessionPieces(model)

	const chosen = Option.filter(model.selectedAttempt, selected =>
		Array.some(pieces.targets, attempt => equal(attempt, selected)),
	)

	const setup =
		model.session.kind === "placing"
			? Option.some(projectSetup(model.session.setup))
			: Option.none()

	const game =
		model.session.kind === "playing"
			? Option.some(projectGame({ game: model.session.game }))
			: Option.none()

	const phase = Option.map(game, game => game.phase)

	const instruction = busy
		? "Generating board. Wait or restart."
		: Option.match(setup, {
				onSome: setup =>
					setup.progress.kind === "complete"
						? "Starting turns."
						: `Seat ${setup.progress.seat} (${Option.getOrThrow(Array.findFirst(setup.seats, seat => setup.progress.kind !== "complete" && seat.id === setup.progress.seat)).color}), round ${setup.progress.round} of 2. Place a ${setup.progress.kind}${setup.progress.kind === "road" ? " touching your new settlement" : " at a marked vertex"}.`,
				onNone: () =>
					Option.match(phase, {
						onNone: () => "",
						onSome: phase =>
							phase.kind === "seven-paused"
								? `Seat ${phase.seat} rolled seven. No resources. Discard and robber resolution arrive in milestone three. Restart to play again.`
								: phase.kind === "roll-pending"
									? `Seat ${phase.request.expected.seat} is rolling.`
									: `Seat ${phase.seat}. ${phase.kind === "awaiting-roll" ? "Roll the dice." : "Build or end turn."}`,
					}),
			})

	const turn = Option.map(game, game => game.turn)

	return h.aside(
		[h.Class("setup-controls"), h.AriaLabel("Game controls")],
		[
			h.p(
				[
					h.Id(Option.isSome(setup) ? "setup-status" : "turn-status"),
					h.Tabindex(-1),
					h.AriaLive("polite"),
					h.Class("setup-status"),
				],
				[instruction, ...Option.toArray(model.placementError)],
			),
			h.label([h.For("seat-count")], ["Seats (changing restarts setup)"]),
			h.select(
				[
					h.Id("seat-count"),
					h.Value(String(state.seatCount)),
					h.OnChange(value => Message.SelectedSeatCount({ seatCount: value === "4" ? 4 : 3 })),
				],
				[h.option([h.Value("3")], ["3 seats"]), h.option([h.Value("4")], ["4 seats"])],
			),
			h.button([h.OnClick(Message.ClickedRestart()), h.Class("restart")], ["Restart setup"]),
			...Option.toArray(
				Option.map(turn, turn =>
					h.div(
						[],
						turn.kind === "awaiting-roll"
							? [
									h.button(
										[
											h.Id("roll"),
											h.Disabled(busy),
											h.OnClick(Message.AttemptedTurn({ attempt: turn.roll })),
										],
										["Roll dice"],
									),
								]
							: turn.kind === "actions"
								? [
										h.button(
											[
												h.Disabled(busy),
												h.OnClick(Message.AttemptedTurn({ attempt: turn.endTurn })),
											],
											["End turn"],
										),
										h.label([h.For("build-kind")], ["Build piece"]),
										h.select(
											[
												h.Id("build-kind"),
												h.Value(model.buildKind),
												h.OnChange(value =>
													Message.SelectedBuildKind({
														kind:
															value === "city"
																? "city"
																: value === "settlement"
																	? "settlement"
																	: "road",
													}),
												),
											],
											Array.map(["road", "settlement", "city"], kind =>
												h.option([h.Value(kind)], [kind]),
											),
										),
										h.p(
											[],
											[
												`Cost: ${Array.join(
													Array.map(
														Resource.literals,
														resource => `${BuildingCosts[model.buildKind][resource]} ${resource}`,
													),
													", ",
												)}.`,
											],
										),
									]
								: [],
					),
				),
			),
			...(Option.isSome(setup) || (Option.isSome(turn) && turn.value.kind === "actions")
				? [
						h.div(
							[h.Class("placement-controls")],
							[
								h.label(
									[h.For("placement-target")],
									[
										Option.isSome(setup) && setup.value.progress.kind !== "complete"
											? `${setup.value.progress.kind === "road" ? "Road" : "Settlement"} target for seat ${setup.value.progress.seat}`
											: `${model.buildKind} target`,
									],
								),
								h.select(
									[
										h.Id("placement-target"),
										h.Disabled(busy),
										h.Value(Option.match(chosen, { onNone: () => "", onSome: targetId })),
										h.OnChange(value =>
											Message.SelectedTarget({
												attempt: Array.findFirst(
													pieces.targets,
													attempt => targetId(attempt) === value,
												),
											}),
										),
									],
									[
										h.option([h.Value("")], ["Choose a marked target"]),
										...Array.map(pieces.targets, attempt => {
											const id = targetId(attempt)
											const target = targetOf(attempt)

											const index =
												target.kind === "road"
													? Option.getOrThrow(
															Array.findFirstIndex(state.board.edges, edge => edge.id === id),
														)
													: Option.getOrThrow(
															Array.findFirstIndex(
																state.board.vertices,
																vertex => vertex.id === id,
															),
														)

											const label = Option.isSome(setup)
												? Option.map(
														Array.findFirst(
															placementChoices({ board: state.board, setup: setup.value }),
															choice => choice.id === id,
														),
														choice => choice.label,
													)
												: Option.none()

											return h.option(
												[h.Value(id)],
												[
													Option.getOrElse(
														label,
														() => `${target.kind === "road" ? "E" : "V"}${index + 1} (${id})`,
													),
												],
											)
										}),
									],
								),
								...Option.match(chosen, {
									onNone: () => [
										h.button(
											[h.Disabled(true)],
											[Option.isSome(setup) ? "Place piece" : "Build piece"],
										),
									],
									onSome: attempt => [
										h.button(
											[h.OnClick(Message.AttemptedPlacement({ attempt }))],
											[`${attempt.kind === "setup" ? "Place" : "Build"} ${targetOf(attempt).kind}`],
										),
									],
								}),
							],
						),
					]
				: []),
			...Option.toArray(
				Option.map(game, game =>
					h.div(
						[],
						[
							h.p(
								[],
								[
									game.phase.kind === "actions" || game.phase.kind === "seven-paused"
										? `Dice ${game.phase.dice[0]} + ${game.phase.dice[1]} = ${game.phase.dice[0] + game.phase.dice[1]}`
										: "",
								],
							),
							h.p(
								[],
								[
									`Bank: ${Array.join(
										Array.map(Resource.literals, resource => `${resource} ${game.bank[resource]}`),
										", ",
									)}`,
								],
							),
						],
					),
				),
			),
			h.div(
				[h.AriaLive("polite"), h.AriaLabel("Game log")],
				Array.map(model.log, entry => h.p([], [entry])),
			),
		],
	)
}
