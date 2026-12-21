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

/** This seat's side of the table, with this turn's buttons. Focus lands on the group, so no key press acts by accident. */
export const ActionPanel = Html.ref("ActionPanel", "div")

/** The group of legal places drawn over the board. */
export const BoardTargets = Html.ref("BoardTargets", "div")

/** One per kind of piece. */
export const PieceButton = Html.ref("PieceButton", "button")

/** The hand, while this seat picks cards to discard. */
export const DiscardHand = Html.ref("DiscardHand", "div")

/** One per choice, by its index. */
export const VictimButton = Html.ref("VictimButton", "button")

/** One per end of the offer: `recipient` declines it and `proposer` cancels it. */
export const TradeClose = Html.ref("TradeClose", "button")

/** One per seat: its answer to this seat's offer. Focus lands beside the button that trades, not on it. */
export const TradeAnswer = Html.ref("TradeAnswer", "div")

/**
 * Focuses `ref` once the render the update caused has committed, and scrolls only if it is out of
 * sight. For a decision that arrives on another seat's turn and runs out in seconds.
 */
export const focusInSight = <N extends HTMLElement>(ref: Renderer.Ref<N>) =>
	HtmlCommand.focus(ref, () => Component.noop)

/** Focuses `ref` without scrolling, once the render the update caused has committed. */
export const focusOn = <N extends HTMLElement>(ref: Renderer.Ref<N>) =>
	HtmlCommand.focus(ref, () => Component.noop, { preventScroll: true })
