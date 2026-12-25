import type { Html } from "effect/ui/html"
import { Button, type ButtonElement } from "effect/ui/kit"

/** A button for what cannot be done now. It keeps the focus, and says that it is unavailable. */
export const unavailable = <M>(button: ButtonElement<M>): ButtonElement<M> =>
	Button({ button }, { props: { disabled: true, focusableWhenDisabled: true } })

type PressableInput<M> = {
	/** The consumer's `h.button`, with its key, id and classes. */
	readonly element: ButtonElement<M>
	readonly disabled: boolean
	/** What a press sends, or what to send for how it was pressed. */
	readonly onPress: M | ((press: Html.PointerPayload) => M)
}

/**
 * The kit's `Button`, which every press in the game goes through. While
 * disabled it cannot be pressed but keeps the focus, so a keyboard does not
 * lose its place while the room answers. Style that state with
 * `data-disabled:`, since the button never has the native attribute.
 */
export const pressable = <M>({ element, disabled, onPress }: PressableInput<M>): ButtonElement<M> =>
	disabled
		? unavailable(element)
		: // The kit's own `onPress` takes only a message, and some presses depend on the pointer.
			Button({ button: element }).on("click", onPress)
