import type { HtmlBuilder } from "foldkit/html"
import { MaritimeAttempt, BuildingCosts, projectGame, projectSetup } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Result, Schema } from "effect"
import { BoardAttempt } from "./board-renderer"
import { developmentControls } from "./development-view"
import { Message, current, parseDiscard, type Model } from "./main"
import { sessionPieces, targetId, targetOf } from "./session-view"
import { placementChoices } from "./setup-view"
import { tradeControls } from "./trade-view"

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

	const choices = Option.match(setup, {
		onNone: () => [],
		onSome: setup => placementChoices({ board: state.board, setup }),
	})

	const instruction = busy
		? "Generating board. Wait or restart."
		: Option.match(setup, {
				onSome: setup =>
					setup.progress.kind === "complete"
						? "Starting turns."
						: // Setup progress names a seat in its projected roster; absence means an engine defect.
							`Seat ${setup.progress.seat} (${Option.getOrThrow(Array.findFirst(setup.seats, seat => setup.progress.kind !== "complete" && seat.id === setup.progress.seat)).color}), round ${setup.progress.round} of 2. Place a ${setup.progress.kind}${setup.progress.kind === "road" ? " touching your new settlement" : " at a marked vertex"}.`,
				onNone: () =>
					Option.match(phase, {
						onNone: () => "",
						onSome: phase =>
							phase.kind === "deck-pending"
								? "Preparing development deck. Wait or restart."
								: phase.kind === "deck-failed"
									? "Development deck preparation failed. Retry or restart."
									: phase.kind === "free-roads"
										? "Place free roads to continue."
										: phase.kind === "terminal"
											? Option.match(
													Option.flatMap(game, game => game.winner),
													{
														onNone: () => "Game over.",
														onSome: winner =>
															`Seat ${winner.seat} wins with ${winner.total} points, including ${winner.hidden} hidden victory points. Game over.`,
													},
												)
											: phase.kind === "discarding"
												? `Seat ${phase.seat} rolled seven. Seat ${phase.queue.actor} must discard.`
												: phase.kind === "moving-robber"
													? `Seat ${phase.seat} ${phase.cause === "knight" ? "played a Knight" : "rolled seven"}. Move the robber to a different hex.`
													: phase.kind === "choosing-victim"
														? `Seat ${phase.seat}, choose an adjacent victim, including empty hands.`
														: phase.kind === "theft-pending"
															? `Seat ${phase.seat} is drawing one resource from seat ${phase.request.victim}.`
															: phase.kind === "theft-failed"
																? `Resource draw failed. Victim seat ${phase.victim} remains committed.`
																: phase.kind === "roll-pending"
																	? `Seat ${phase.request.expected.seat} is rolling.`
																	: phase.kind === "actions" && Option.isSome(phase.offer)
																		? `Seat ${phase.seat}. Trade offered by seat ${phase.offer.value.from} to seat ${phase.offer.value.to}. Respond or close to resume the turn.`
																		: `Seat ${phase.seat}. ${phase.kind === "awaiting-roll" ? "Roll the dice." : "Build, trade or end turn."}`,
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
			developmentControls({ model, h }),
			tradeControls({ model, h }),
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
			...Option.toArray(
				Option.map(game, game => {
					const turn = game.turn

					if (turn.kind === "actions") {
						const selected = Option.filter(model.selectedMaritime, selected =>
							Array.some(turn.maritime, attempt =>
								Schema.toEquivalence(MaritimeAttempt)(attempt, selected),
							),
						)

						const key = (give: Resource, receive: Resource) => `${give}:${receive}`

						// The engine projects end-turn attempts for the active seat in this same roster.
						const hand = Option.getOrThrow(
							Array.findFirst(game.seats, seat => seat.id === turn.endTurn.expected.seat),
						).hand

						return h.div(
							[],
							[
								h.label([h.For("maritime-pair")], ["Bank or owned-port exchange"]),
								h.select(
									[
										h.Id("maritime-pair"),
										h.Disabled(busy),
										h.Value(
											Option.match(selected, {
												onNone: () => "",
												onSome: attempt => key(attempt.give, attempt.receive),
											}),
										),
										h.OnChange(value =>
											Message.SelectedMaritime({
												attempt: Array.findFirst(
													turn.maritime,
													attempt => key(attempt.give, attempt.receive) === value,
												),
											}),
										),
									],
									[
										h.option([h.Value("")], ["Choose an exchange"]),
										...Array.flatMap(Resource.literals, give =>
											Array.map(
												Array.filter(Resource.literals, receive => receive !== give),
												receive => {
													const available = Array.some(
														turn.maritime,
														attempt => attempt.give === give && attempt.receive === receive,
													)

													const reason =
														hand[give] < turn.rates[give]
															? "insufficient cards"
															: game.bank[receive] === 0
																? "bank empty"
																: "turn capacity exhausted"

													return h.option(
														[h.Value(key(give, receive)), h.Disabled(!available)],
														[
															`Give ${turn.rates[give]} ${give} for 1 ${receive}${available ? "" : ` (${reason})`}`,
														],
													)
												},
											),
										),
									],
								),
								h.p(
									[h.AriaLive("polite")],
									[
										Option.match(selected, {
											onNone: () =>
												"Choose an available exchange. Rates use your owned port buildings.",
											onSome: attempt =>
												`Pay ${turn.rates[attempt.give]} ${attempt.give}. Receive 1 ${attempt.receive}.`,
										}),
									],
								),
								...Option.toArray(
									Option.map(selected, attempt =>
										h.button(
											[h.Disabled(busy), h.OnClick(Message.AttemptedTurn({ attempt }))],
											["Exchange cards"],
										),
									),
								),
							],
						)
					}

					if (turn.kind === "discarding") {
						const fields = Option.isSome(model.discardDraft)
							? model.discardDraft.value.fields
							: { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

						const draft = { expected: turn.expected, fields }
						const parsed = parseDiscard(fields)

						const sum = Result.isSuccess(parsed)
							? Array.reduce(Resource.literals, 0, (sum, r) => sum + parsed.success[r])
							: 0

						const valid =
							Result.isSuccess(parsed) &&
							sum === turn.required &&
							Array.every(Resource.literals, r => parsed.success[r] <= turn.hand[r])

						return h.div(
							[],
							[
								...Array.flatMap(Resource.literals, resource => [
									h.label(
										[h.For(`discard-${resource}`)],
										[
											`Seat ${turn.expected.seat} ${resource} to discard (holding ${turn.hand[resource]})`,
										],
									),
									h.input([
										h.Id(`discard-${resource}`),
										h.Type("number"),
										h.Min("0"),
										h.Max(String(turn.hand[resource])),
										h.Step("1"),
										h.Value(fields[resource]),
										h.Disabled(busy),
										h.OnInput(value =>
											Message.EditedDiscard({ expected: turn.expected, resource, value }),
										),
									]),
								]),
								h.p(
									[h.AriaLive("polite")],
									[
										`Selected ${sum} of ${turn.required} required. ${valid ? "Ready to discard." : "Choose exact whole card counts within your hand."}`,
									],
								),
								h.button(
									[h.Disabled(busy || !valid), h.OnClick(Message.SubmittedDiscard({ draft }))],
									["Discard cards"],
								),
							],
						)
					}

					if (turn.kind === "choosing-victim")
						return h.div(
							[],
							Array.map(turn.choices, (attempt, index) =>
								h.button(
									[
										h.Id(`victim-${index}`),
										h.Disabled(busy),
										h.OnClick(Message.AttemptedTurn({ attempt })),
									],
									[
										// The engine projects victim choices only for seats in this same roster.
										`Steal from seat ${attempt.victim} (${Array.reduce(Resource.literals, 0, (sum, r) => sum + Option.getOrThrow(Array.findFirst(game.seats, s => s.id === attempt.victim)).hand[r])} cards)`,
									],
								),
							),
						)

					if (turn.kind === "theft-failed")
						return turn.recovery.kind === "retry"
							? h.button(
									[
										h.Id("retry-theft"),
										h.Disabled(busy),
										h.OnClick(Message.AttemptedTurn({ attempt: turn.recovery.attempt })),
									],
									["Retry resource draw"],
								)
							: h.p(
									[],
									[
										"Resource draw capacity exhausted. Restart setup or choose New board to recover.",
									],
								)

					if (turn.kind === "deck-failed")
						return Option.match(turn.retry, {
							onNone: () => h.p([], ["Deck preparation capacity exhausted. Restart setup."]),
							onSome: attempt =>
								h.button(
									[
										h.Id("retry-deck"),
										h.Disabled(busy),
										h.OnClick(Message.AttemptedTurn({ attempt })),
									],
									["Retry deck preparation"],
								),
						})

					if (turn.kind === "unavailable")
						return h.p([], ["Turn capacity exhausted. Restart setup or choose New board."])

					return h.div([], [])
				}),
			),

			...(Option.isSome(setup) ||
			(Option.isSome(turn) &&
				(turn.value.kind === "actions" ||
					turn.value.kind === "free-roads" ||
					turn.value.kind === "moving-robber"))
				? [
						h.div(
							[h.Class("placement-controls")],
							[
								h.label(
									[h.For("placement-target")],
									[
										Option.isSome(setup) && setup.value.progress.kind !== "complete"
											? `${setup.value.progress.kind === "road" ? "Road" : "Settlement"} target for seat ${setup.value.progress.seat}`
											: Option.isSome(turn) && turn.value.kind === "moving-robber"
												? "Robber hex target"
												: Option.isSome(turn) && turn.value.kind === "free-roads"
													? "Free road target"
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

											// Engine targets reference this board; a missing ID means mismatched projections.
											const index =
												target.kind === "hex"
													? Option.getOrThrow(
															Array.findFirstIndex(state.board.hexes, hex => hex.id === id),
														)
													: target.kind === "road"
														? Option.getOrThrow(
																Array.findFirstIndex(state.board.edges, edge => edge.id === id),
															)
														: Option.getOrThrow(
																Array.findFirstIndex(
																	state.board.vertices,
																	vertex => vertex.id === id,
																),
															)

											const label = Option.map(
												Array.findFirst(choices, choice => choice.id === id),
												choice => choice.label,
											)

											return h.option(
												[h.Value(id)],
												[
													Option.getOrElse(label, () => {
														if (target.kind === "hex") {
															// Engine robber targets reference this board; absence means mismatched projections.
															const hex = Option.getOrThrow(
																Array.findFirst(state.board.hexes, hex => hex.id === target.hex),
															)

															return `H${index + 1} · ${hex.face.terrain}${"number" in hex.face ? ` ${hex.face.number}` : ""} (${id})`
														}

														return `${target.kind === "road" ? "E" : "V"}${index + 1} (${id})`
													}),
												],
											)
										}),
									],
								),
								...Option.match(chosen, {
									onNone: () => [
										h.button(
											[h.Disabled(true)],
											[
												Option.isSome(setup)
													? "Place piece"
													: Option.isSome(turn) && turn.value.kind === "moving-robber"
														? "Move robber"
														: Option.isSome(turn) && turn.value.kind === "free-roads"
															? "Place free road"
															: "Build piece",
											],
										),
									],
									onSome: attempt => [
										h.button(
											[h.OnClick(Message.AttemptedPlacement({ attempt }))],
											[
												attempt.kind === "free-road"
													? "Place free road"
													: `${attempt.kind === "robber" ? "Move robber to" : attempt.kind === "setup" ? "Place" : "Build"} ${targetOf(attempt).kind}`,
											],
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
									"dice" in game.phase
										? `Dice ${game.phase.dice[0]} + ${game.phase.dice[1]} = ${game.phase.dice[0] + game.phase.dice[1]}`
										: "timing" in game.phase
											? game.phase.timing.kind === "before-roll"
												? "Before rolling."
												: `Dice ${game.phase.timing.dice[0]} + ${game.phase.timing.dice[1]} = ${game.phase.timing.dice[0] + game.phase.timing.dice[1]}`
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
