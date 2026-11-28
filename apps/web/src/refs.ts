import { Component, type Renderer } from "@effect/ui"
import { Html, HtmlCommand } from "@effect/ui/html"

/**
 * The elements update moves focus to. The root's views write them, and a ref
 * resolves only in the component instance that issued the Command, so a child
 * component that needs focus declares and focuses its own.
 */
export const OnlineStatus = Html.ref("OnlineStatus", "div")

/** The line that says what the game waits for, during setup and play. */
export const TurnStatus = Html.ref("TurnStatus", "p")

export const RollButton = Html.ref("RollButton", "button")

export const MaritimePair = Html.ref("MaritimePair", "select")

export const PlacementTarget = Html.ref("PlacementTarget", "select")

/** One per resource. */
export const DiscardField = Html.ref("DiscardField", "input")

/** One per choice, by its index. */
export const VictimButton = Html.ref("VictimButton", "button")

/** One per side and resource, as `give-lumber`. */
export const TradeField = Html.ref("TradeField", "input")

/** One per end of the offer: `recipient` declines it and `proposer` cancels it. */
export const TradeClose = Html.ref("TradeClose", "button")

/** One per kind of card that needs a resource choice, as `play-monopoly`. */
export const DevelopmentOpener = Html.ref("DevelopmentOpener", "button")

export const DevelopmentChoice = Html.ref("DevelopmentChoice", "select")

/** Focuses `ref` without scrolling, once the render the update caused has committed. */
export const focusOn = <N extends HTMLElement>(ref: Renderer.Ref<N>) =>
	HtmlCommand.focus(ref, () => Component.noop, { preventScroll: true })
