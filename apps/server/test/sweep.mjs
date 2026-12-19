// The sweep is a plain Node driver outside the product build: it spreads games over worker threads
// and prints a report. Only the rules that style conflicts with:
/* oxlint-disable effecttsgo/async-function, effecttsgo/new-promise, effecttsgo/node-builtin-import,
   effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-record, effecttsgo/prefer-effect-string,
   effecttsgo/strict-boolean-expressions, anti-slop-effect/no-nullish-absence */
/**
 * Measures trading between bots over whole games: `vpr --filter @settle/server sweep`.
 *
 * At tables of three and four it plays the shipped bot against itself, the same bot without trades
 * against itself, one trading bot among bots that do not trade, and one that does not trade among
 * bots that do. The odd seat out sits in every position for the same number of games.
 *
 *   --games 400               Games for each of those eight cases, rounded up to fill every position.
 *   --workers 8               Games played at once. Half the machine's cores without it.
 *   --only "one does"         Only the cases whose name contains this.
 *   --weight tradeMissing=12  Plays every case with another value for one of the bots' weights.
 *                             Repeatable.
 *   --rival tradeMissing=12   Adds a case: one seat with this value among shipped bots. Repeatable.
 */
import { availableParallelism } from "node:os"
import { parseArgs } from "node:util"
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads"
import { Weights } from "@settle/bots"
import { Array, Effect, Number as Num } from "effect"
import { cardsIn, playTable, refusesTrades, trades } from "./bot-table.ts"

const rival = view =>
	Effect.suspend(() => {
		const shipped = { ...Weights }
		Object.assign(Weights, workerData.rival)

		// A decision never suspends, so no other seat's is made with these weights.
		return Effect.ensuring(
			trades(view),
			Effect.sync(() => Object.assign(Weights, shipped)),
		)
	})

const policies = { trades, refusesTrades, rival }

const play = async ({ seats, seed }) =>
	Effect.runPromise(playTable({ policies: Array.map(seats, name => policies[name]), seed }))

const weightsFrom = entries =>
	Object.fromEntries(
		Array.map(entries, entry => {
			const [name, value] = entry.split("=")

			if (!(name in Weights)) throw new Error(`No weight is named ${name}`)

			return [name, Number(value)]
		}),
	)

const options = () => {
	const { values } = parseArgs({
		options: {
			games: { type: "string", default: "400" },
			workers: { type: "string", default: String(Math.ceil(availableParallelism() / 2)) },
			only: { type: "string", default: "" },
			rival: { type: "string", multiple: true, default: [] },
			weight: { type: "string", multiple: true, default: [] },
		},
	})

	return {
		games: Number(values.games),
		only: values.only,
		workers: Number(values.workers),
		rival: weightsFrom(values.rival),
		weights: weightsFrom(values.weight),
	}
}

/** The games of one case: `odd` in each position in turn among seats that all play by `rest`. */
const casesOf = games =>
	Array.flatMap([3, 4], size =>
		Array.map(
			[
				{ name: "nobody trades", rest: "refusesTrades" },
				{ name: "everybody trades", rest: "trades" },
				{ name: "one trades", rest: "refusesTrades", odd: "trades" },
				{ name: "one does not trade", rest: "trades", odd: "refusesTrades" },
				{ name: "one rival", rest: "trades", odd: "rival" },
			],
			({ name, rest, odd }) => ({
				size,
				name,
				odd: odd !== undefined,
				games: Array.makeBy(Math.ceil(games / size) * size, index => {
					const position = index % size

					return {
						// One seed is played once from each position.
						seed: odd === undefined ? index + 1 : Math.floor(index / size) + 1,
						position,
						seats: Array.makeBy(size, seat =>
							odd !== undefined && seat === position ? odd : rest,
						),
					}
				}),
			}),
		),
	)

/** Plays every job on `count` threads and returns the results in order. */
const playAll = (jobs, count, data) =>
	new Promise((resolve, reject) => {
		const results = []
		let next = 0
		let done = 0

		const workers = Array.makeBy(Math.min(count, jobs.length), () => {
			const worker = new Worker(new URL(import.meta.url), { workerData: data })

			const give = () => {
				if (next < jobs.length) worker.postMessage({ index: next, job: jobs[next++] })
			}

			worker.on("message", ({ index, result }) => {
				results[index] = result
				done++

				if (done === jobs.length) {
					for (const each of workers) each.terminate()
					resolve(results)
				} else give()
			})
			worker.on("error", reject)
			give()

			return worker
		})
	})

const mean = values => Num.sumAll(values) / values.length

const fixed = value => value.toFixed(2)

const report = ({ size, name, odd, games }, results) => {
	const offers = Array.flatMap(results, result => result.offers)
	const accepted = Array.filter(offers, offer => offer.accepted)
	const turns = Array.map(results, result => result.turns)
	const sorted = turns.toSorted((a, b) => a - b)

	const row = {
		seats: size,
		case: name,
		games: results.length,
		rejected: Num.sumAll(Array.map(results, result => result.rejected)),
		turns: `${fixed(mean(turns))} (median ${sorted[Math.floor(sorted.length / 2)]}, ${sorted[0]} to ${sorted.at(-1)})`,
		"bank trades": fixed(mean(Array.map(results, result => result.bankTrades))),
		offers: fixed(offers.length / results.length),
		accepted: fixed(accepted.length / results.length),
		// Each turn is one bot's, and it may ask every other seat.
		"offers to a seat a turn": fixed(offers.length / Num.sumAll(turns) / (size - 1)),
	}

	if (accepted.length > 0)
		row["cards for cards"] =
			`${fixed(mean(Array.map(accepted, ({ terms }) => cardsIn(terms.give))))} for ${fixed(mean(Array.map(accepted, ({ terms }) => cardsIn(terms.receive))))}`

	if (odd) {
		const won = Array.filter(
			results,
			({ winner }, index) => winner === ["A", "B", "C", "D"][games[index].position],
		).length

		const share = won / results.length
		const error = Math.sqrt(((1 / size) * (1 - 1 / size)) / results.length)
		row["wins of the odd seat"] =
			`${(100 * share).toFixed(1)}% (even ${(100 / size).toFixed(1)}%, standard error ${(100 * error).toFixed(1)})`
	}

	return row
}

if (isMainThread) {
	const { games, workers, only, rival, weights } = options()

	const cases = Array.filter(casesOf(games), ({ name }) =>
		name === "one rival" ? Object.keys(rival).length > 0 : name.includes(only),
	)

	const results = await playAll(
		Array.flatMap(cases, each => each.games),
		workers,
		{ rival, weights },
	)

	let start = 0

	for (const each of cases) {
		const row = report(each, results.slice(start, start + each.games.length))
		start += each.games.length
		process.stdout.write(
			`${Array.map(Object.entries(row), ([key, value]) => `${key}: ${value}`).join("\n  ")}\n\n`,
		)
	}
} else {
	Object.assign(Weights, workerData.weights)
	parentPort.on("message", async ({ index, job }) => {
		parentPort.postMessage({ index, result: await play(job) })
	})
}
