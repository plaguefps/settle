import { Array } from "effect"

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
 * A card's way over the table as keyframes: up out of where it starts, then along an arc to where it
 * lands. They are transforms and opacity alone, so the browser runs them off the main thread.
 */
export const flightPath = ({ from, to }: FlightPathInput): ReadonlyArray<Keyframe> => {
	const lifted = { ...from, y: from.y - 38, scale: Math.max(0.62, to.scale) }
	const top = { x: mix(lifted.x, to.x, 0.4), y: Math.min(lifted.y, to.y) - 60 }
	const crossing = riseMillis / flightMillis

	const along = (t: number): Pose => {
		const at = pace(t)
		const back = 1 - at

		return {
			x: back * back * lifted.x + 2 * back * at * top.x + at * at * to.x,
			y: back * back * lifted.y + 2 * back * at * top.y + at * at * to.y,
			scale: mix(lifted.scale, to.scale, at),
			tilt: mix(0, to.tilt, at),
		}
	}

	return [
		{
			offset: 0,
			opacity: 0,
			transform: transformOf({ ...from, y: from.y + 6 }),
			easing: "cubic-bezier(0.23, 1, 0.32, 1)",
		},
		...Array.makeBy(steps + 1, step => ({
			offset: mix(crossing, 1, step / steps),
			opacity: 1,
			transform: transformOf(along(step / steps)),
		})),
	]
}

/** How a card turns face down in the second half of its way, into a hand that only its player reads. */
export const turnOver: ReadonlyArray<Keyframe> = [
	{ offset: 0, transform: "perspective(700px) rotateY(0deg)" },
	{ offset: 0.5, transform: "perspective(700px) rotateY(0deg)", easing: "ease-in-out" },
	{ offset: 0.88, transform: "perspective(700px) rotateY(180deg)" },
	{ offset: 1, transform: "perspective(700px) rotateY(180deg)" },
]
