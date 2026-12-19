import { Component, type Renderer } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"

/**
 * The elements update moves focus to. The root's views write them, and a ref
 * resolves only in the component instance that issued the Command, so a child
 * component that needs focus declares and focuses its own.
 */
export const StatusBanner = Html.ref("StatusBanner", "div")

/** The line that says what the game waits for, during setup and play. */
export const TurnStatus = Html.ref("TurnStatus", "p")

export const RollButton = Html.ref("RollButton", "button")

export const MaritimePair = Html.ref("MaritimePair", "select")

export const PlacementTarget = Html.ref("PlacementTarget", "select")

/** One per resource. */
export const DiscardField = Html.ref("DiscardField", "input")

/** One per choice, by its index. */
export const VictimButton = Html.ref("VictimButton", "button")

/** One per end of the offer: `recipient` declines it and `proposer` cancels it. */
export const TradeClose = Html.ref("TradeClose", "button")

/**
 * Focuses `ref` once the render the update caused has committed, and scrolls only if it is out of
 * sight. For a decision that arrives on another seat's turn and runs out in seconds.
 */
export const focusInSight = <N extends HTMLElement>(ref: Renderer.Ref<N>) =>
	HtmlCommand.focus(ref, () => Component.noop)

/** Focuses `ref` without scrolling, once the render the update caused has committed. */
export const focusOn = <N extends HTMLElement>(ref: Renderer.Ref<N>) =>
	HtmlCommand.focus(ref, () => Component.noop, { preventScroll: true })
