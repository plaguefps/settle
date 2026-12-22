import { Array, Number as Num } from "effect"

/** Where a card is on the screen: its middle, its size beside a card in your hand, and its tilt. */
export type Pose = {
	readonly x: number
	readonly y: number
	readonly scale: number
	/** In degrees. */
	readonly tilt: number
}

type FlightPathInput = {
	readonly from: Pose
	readonly to: Pose
	/** Whether it comes up out of a tile. Otherwise it lifts off a hand or a pile it already lay on. */
	readonly emerges: boolean
}

/** How long a card takes to come up out of its tile, and then to cross the table. */
const riseMillis = 180

const crossMillis = 460

export const flightMillis = riseMillis + crossMillis

const steps = 20

/** Leaves gently and lands with speed left, so the hand takes the card rather than waits for it. */
const pace = (t: number) => 0.6 * t * t * (3 - 2 * t) + 0.4 * t ** 1.4

const mix = (a: number, b: number, t: number) => a + (b - a) * t

const transformOf = ({ x, y, scale, tilt }: Pose) =>
	`translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${tilt.toFixed(1)}deg) scale(${scale.toFixed(3)})`

/**
 * How near the top of the screen a card may fly. One that starts nearer sets off without lifting,
 * so a hand or a pile up there keeps its cards in sight.
 */
const highest = 56

/**
 * A card's way over the table as keyframes: up out of where it starts, then along an arc to where it
 * lands. They are transforms and opacity alone, so the browser runs them off the main thread.
 */
export const flightPath = ({ from, to, emerges }: FlightPathInput): ReadonlyArray<Keyframe> => {
	const lift = Num.clamp(from.y - highest, { minimum: 0, maximum: emerges ? 38 : 18 })

	const lifted = {
		...from,
		y: from.y - lift,
		// Out of a tile it grows to a size that can be read. Off a stack it is the card that lay there.
		scale: emerges ? Math.max(0.62, to.scale) : from.scale,
	}

	const top = {
		x: mix(lifted.x, to.x, 0.4),
		y: Math.max(Math.min(lifted.y, to.y) - 60, highest),
	}

	const crossing = riseMillis / flightMillis

	const along = (t: number): Pose => {
		const at = pace(t)
		const back = 1 - at

		return {
			x: back * back * lifted.x + 2 * back * at * top.x + at * at * to.x,
			y: back * back * lifted.y + 2 * back * at * top.y + at * at * to.y,
			scale: mix(lifted.scale, to.scale, at),
			tilt: mix(lifted.tilt, to.tilt, at),
		}
	}

	return [
		{
			offset: 0,
			opacity: emerges ? 0 : 1,
			transform: transformOf(emerges ? { ...from, y: from.y + 6 } : from),
			easing: "cubic-bezier(0.23, 1, 0.32, 1)",
		},
		...Array.makeBy(steps + 1, step => ({
			offset: mix(crossing, 1, step / steps),
			opacity: 1,
			transform: transformOf(along(step / steps)),
		})),
	]
}

export type Side = "face" | "back"

type TurningInput = {
	readonly from: Side
	readonly to: Side
	/** The side it shows as it crosses the table. */
	readonly over: Side
}

const turned = (degrees: number) => ({ transform: `perspective(700px) rotateY(${degrees}deg)` })

/**
 * How a card turns on its way: from the side it showed where it lay, to the side it crosses the
 * table on, to the side it shows where it lands. It always turns the same way round.
 */
export const turning = ({ from, to, over }: TurningInput): ReadonlyArray<Keyframe> => {
	const middle = over === "back" ? 180 : 0
	const start = from === over ? middle : middle - 180
	const end = to === over ? middle : middle + 180

	return [
		{ offset: 0, ...turned(start) },
		{ offset: 0.14, ...turned(start), easing: "ease-in-out" },
		{ offset: 0.46, ...turned(middle) },
		{ offset: 0.54, ...turned(middle), easing: "ease-in-out" },
		{ offset: 0.88, ...turned(end) },
		{ offset: 1, ...turned(end) },
	]
}
