// The sweep is a plain Node driver outside the product build: it spreads games over worker threads
// and prints a report. Only the rules that style conflicts with:
/* oxlint-disable effecttsgo/async-function, effecttsgo/new-promise, effecttsgo/node-builtin-import,
   effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-record, effecttsgo/prefer-effect-string,
   effecttsgo/strict-boolean-expressions, anti-slop-effect/no-nullish-absence */
/**
 * Measures the bots over whole games: `vpr --filter @settle/server sweep`.
 *
 * Alone, it measures trading. At tables of three and four it plays the shipped bot against itself,
 * the same bot without trades against itself, one trading bot among bots that do not trade, and one
 * that does not trade among bots that do.
 *
 * With `--against`, it compares this checkout's bot with the one in another checkout: this bot
 * against itself, one of this bot among the other's, and one of the other's among this bot. For an
 * older bot, add a worktree of its commit, and remove it afterwards:
 *
 *   git worktree add --detach /tmp/old-bot <commit>
 *   vpr --filter @settle/server sweep --against /tmp/old-bot/packages/bots
 *
 * The odd seat out sits in every position for the same number of games.
 *
 *   --against <path>          A `packages/bots` directory, as an absolute path. It needs no install:
 *                             its rules and libraries come from this checkout.
 *   --games 400               Games for each case and table size, rounded up to fill every position.
 *   --from 1                  The first seed. Tune a change on one range of seeds, and confirm it on
 *                             another.
 *   --workers 8               Games played at once. Half the machine's cores without it.
 *   --seats 3                 Only tables of this size.
 *   --only "one does"         Only the cases whose name contains this.
 *   --weight tradeMissing=12  Plays every case with another value for one of the bots' weights.
 *                             Repeatable.
 *   --rival tradeMissing=12   Adds a case: one seat with this value among shipped bots. Repeatable.
 *
 * The times of one decision are only fair with `--workers 1`, when nothing else needs the machine.
 */
import { registerHooks } from "node:module"
import { availableParallelism } from "node:os"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads"
import { Weights } from "@settle/bots"
import { Array, Effect, Number as Num, Order } from "effect"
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

/** The bot of another checkout, playing by this one's engine, model and Effect. */
const otherBot = async path => {
	const root = pathToFileURL(`${resolve(path)}/`).href

	registerHooks({
		resolve: (specifier, context, next) =>
			context.parentURL?.startsWith(root) && !specifier.startsWith(".")
				? next(specifier, { ...context, parentURL: import.meta.url })
				: next(specifier, context),
	})

	return (await import(new URL("src/index.ts", root).href)).decide
}

const policies = { trades, refusesTrades, rival }

/** Plays one game, and times every decision of this checkout's bot in milliseconds. */
const play = async ({ seats, seed }) => {
	const times = []

	const timed = view =>
		Effect.suspend(() => {
			const start = performance.now()

			return Effect.tap(trades(view), () =>
				Effect.sync(() => times.push(performance.now() - start)),
			)
		})

	const result = await Effect.runPromise(
		playTable({
			policies: Array.map(seats, name => (name === "trades" ? timed : policies[name])),
			seed,
		}),
	)

	return { ...result, times }
}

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
			against: { type: "string" },
			from: { type: "string", default: "1" },
			games: { type: "string", default: "400" },
			workers: { type: "string", default: String(Math.ceil(availableParallelism() / 2)) },
			seats: { type: "string" },
			only: { type: "string", default: "" },
			rival: { type: "string", multiple: true, default: [] },
			weight: { type: "string", multiple: true, default: [] },
		},
	})

	return {
		against: values.against,
		from: Number(values.from),
		games: Number(values.games),
		sizes: values.seats === undefined ? [3, 4] : [Number(values.seats)],
		only: values.only,
		workers: Number(values.workers),
		rival: weightsFrom(values.rival),
		weights: weightsFrom(values.weight),
	}
}

const trading = [
	{ name: "nobody trades", rest: "refusesTrades" },
	{ name: "everybody trades", rest: "trades" },
	{ name: "one trades", rest: "refusesTrades", odd: "trades" },
	{ name: "one does not trade", rest: "trades", odd: "refusesTrades" },
]

const comparison = [
	{ name: "only this bot", rest: "trades" },
	{ name: "one of this bot among the other", rest: "other", odd: "trades" },
	{ name: "one of the other among this bot", rest: "trades", odd: "other" },
]

/** The games of one case: `odd` in each position in turn among seats that all play by `rest`. */
const casesOf = ({ against, from, games, sizes, only, rival: weights }) => {
	const chosen = Array.filter(against === undefined ? trading : comparison, ({ name }) =>
		name.includes(only),
	)

	const rivals =
		Object.keys(weights).length > 0 ? [{ name: "one rival", rest: "trades", odd: "rival" }] : []

	return Array.flatMap(sizes, size =>
		Array.map([...chosen, ...rivals], ({ name, rest, odd }) => ({
			size,
			name,
			odd: odd !== undefined,
			games: Array.makeBy(Math.ceil(games / size) * size, index => {
				const position = index % size

				return {
					// One seed is played once from each position.
					seed: from + (odd === undefined ? index : Math.floor(index / size)),
					position,
					seats: Array.makeBy(size, seat => (odd !== undefined && seat === position ? odd : rest)),
				}
			}),
		})),
	)
}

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

const percent = share => `${(100 * share).toFixed(1)}%`

/** A share of `count` games and its standard error. */
const shareOf = (won, count) => {
	const share = won / count

	return `${percent(share)} (standard error ${(100 * Math.sqrt((share * (1 - share)) / count)).toFixed(1)})`
}

const roster = ["A", "B", "C", "D"]

const report = ({ size, name, odd, games }, results) => {
	const averageOf = value => mean(Array.map(results, value))
	const offers = Array.flatMap(results, result => result.offers)
	const accepted = Array.filter(offers, offer => offer.accepted)
	const turns = Array.map(results, result => result.turns)
	const sorted = Array.sort(turns, Order.Number)

	const times = Array.sort(
		Array.flatMap(results, result => result.times),
		Order.Number,
	)

	const row = {
		seats: size,
		case: name,
		games: results.length,
		rejected: Num.sumAll(Array.map(results, result => result.rejected)),
		turns: `${fixed(mean(turns))} (median ${sorted[Math.floor(sorted.length / 2)]}, ${sorted[0]} to ${sorted.at(-1)})`,
		"turns ended above seven cards": percent(
			Num.sumAll(Array.map(results, result => result.endedOverSeven)) / Num.sumAll(turns),
		),
		"bank trades": fixed(averageOf(result => result.bankTrades)),
		offers: fixed(offers.length / results.length),
		accepted: fixed(accepted.length / results.length),
		// Each turn is one bot's, and it may ask every other seat.
		"offers to a seat a turn": fixed(offers.length / Num.sumAll(turns) / (size - 1)),
		"a winner has": Array.join(
			[
				`${fixed(averageOf(({ won }) => won.settlements))} settlements`,
				`${fixed(averageOf(({ won }) => won.cities))} cities`,
				`${fixed(averageOf(({ won }) => won.victoryCards))} victory cards`,
				`Longest Road in ${percent(averageOf(({ won }) => Number(won.longestRoad)))}`,
				`Largest Army in ${percent(averageOf(({ won }) => Number(won.largestArmy)))}`,
			],
			", ",
		),
		"wins by seat": Array.join(
			Array.map(
				Array.take(roster, size),
				seat => `${seat} ${Array.filter(results, ({ winner }) => winner === seat).length}`,
			),
			", ",
		),
	}

	if (accepted.length > 0)
		row["cards for cards"] =
			`${fixed(mean(Array.map(accepted, ({ terms }) => cardsIn(terms.give))))} for ${fixed(mean(Array.map(accepted, ({ terms }) => cardsIn(terms.receive))))}`

	if (times.length > 0)
		row["one decision"] =
			`${fixed(mean(times))} ms on average, ${fixed(times[Math.floor(0.99 * times.length)])} ms at the 99th percentile, ${fixed(times.at(-1))} ms at most`

	if (odd)
		row["wins of the odd seat"] =
			`${shareOf(Array.filter(results, ({ winner }, index) => winner === roster[games[index].position]).length, results.length)}, even ${percent(1 / size)}`

	return row
}

if (isMainThread) {
	const { workers, rival: weights, weights: shipped, ...chosen } = options()
	const cases = casesOf({ ...chosen, rival: weights })

	const results = await playAll(
		Array.flatMap(cases, each => each.games),
		workers,
		{ against: chosen.against, rival: weights, weights: shipped },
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

	if (workerData.against !== undefined) policies.other = await otherBot(workerData.against)
	parentPort.on("message", async ({ index, job }) => {
		parentPort.postMessage({ index, result: await play(job) })
	})
}
