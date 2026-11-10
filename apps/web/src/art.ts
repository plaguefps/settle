import type { Message } from "./main"
import type { HtmlBuilder } from "foldkit/html"
import { artwork, artworkSvg, artworkView } from "./terrain-art"

export const terrains = [
	{ name: "forest", label: "Forest", resource: "Lumber", color: "#396a38" },
	{ name: "pasture", label: "Pasture", resource: "Wool", color: "#91aa50" },
	{ name: "fields", label: "Fields", resource: "Grain", color: "#d7ac48" },
	{ name: "hills", label: "Hills", resource: "Brick", color: "#aa6543" },
	{ name: "mountains", label: "Mountains", resource: "Ore", color: "#839399" },
	{ name: "desert", label: "Desert", resource: "No resource", color: "#d8bb7e" },
] as const

export const colors = [
	{ name: "Red", value: "#bf473c" },
	{ name: "Blue", value: "#427ca5" },
	{ name: "Orange", value: "#e48a35" },
	{ name: "White", value: "#ede8d9" },
] as const

export const piece = ({
	kind,
	h,
}: {
	readonly kind: "road" | "settlement" | "city"
	readonly h: HtmlBuilder<Message>
}) => {
	const outline = [h.Stroke("#17313d"), h.StrokeWidth("1.5"), h.StrokeLinejoin("round")]

	if (kind === "road") {
		return h.g(
			[],
			[
				h.path(
					[...outline, h.Fill("currentColor"), h.D("M-27 -5 L22 -5 L29 0 L29 9 L-22 9 L-27 4 Z")],
					[],
				),
				h.path([h.Fill("#fff"), h.Opacity(".3"), h.D("M-27 -5 L22 -5 L29 0 L-22 0 Z")], []),
				h.path([h.Fill("#000"), h.Opacity(".18"), h.D("M-22 0 L29 0 L29 9 L-22 9 Z")], []),
				h.path([h.Stroke("#fff"), h.StrokeOpacity(".25"), h.D("M-17 2 H22")], []),
			],
		)
	}

	const front =
		kind === "settlement"
			? "M-21 4 L-21 -12 L-7 -26 L7 -12 L7 13 L-21 13 Z"
			: "M-26 13 L-26 -11 L-13 -24 L0 -11 L0 -1 L10 -1 L10 -24 L22 -34 L34 -24 L34 13 Z"

	const side =
		kind === "settlement" ? "M7 -12 L19 -18 L19 6 L7 13 Z" : "M34 -24 L43 -29 L43 6 L34 13 Z"

	return h.g(
		[],
		[
			h.path([...outline, h.Fill("currentColor"), h.D(front)], []),
			h.path(
				[
					h.Fill("#fff"),
					h.Opacity(".3"),
					h.D(
						kind === "settlement"
							? "M-21 -12 L-7 -26 L7 -12 L0 -9 L-7 -17 L-17 -8 Z"
							: "M-26 -11 L-13 -24 L0 -11 L-6 -7 L-13 -16 L-22 -7 Z M10 -24 L22 -34 L34 -24 L27 -20 L22 -27 L15 -20 Z",
					),
				],
				[],
			),
			h.path([...outline, h.Fill("currentColor"), h.D(side)], []),
			h.path([h.Fill("#000"), h.Opacity(".2"), h.D(side)], []),
			h.path(
				[
					...outline,
					h.Fill("currentColor"),
					h.D(
						kind === "settlement"
							? "M7 -12 L19 -18 L5 -32 L-7 -26 Z"
							: "M22 -34 L31 -39 L43 -29 L34 -24 Z",
					),
				],
				[],
			),
			h.path(
				[
					h.Fill("#17313d"),
					h.FillOpacity(".65"),
					h.D(
						kind === "settlement"
							? "M-11 13 V1 H-3 V13 Z"
							: "M-18 13 V0 H-10 V13 Z M18 -14 H25 V-6 H18 Z M18 2 H25 V10 H18 Z",
					),
				],
				[],
			),
		],
	)
}

const robberArtwork = () => {
	const h = artwork

	return h.g(
		[],
		[
			h.ellipse(
				[h.Cx("0"), h.Cy("23"), h.Rx("16"), h.Ry("5"), h.Fill("#162a32"), h.Opacity(".3")],
				[],
			),
			h.path(
				[
					h.D(
						"M-13 21 Q-16 17 -9 9 L-7 -5 Q-14 -10 -8 -17 Q-4 -23 3 -20 Q12 -18 10 -11 Q9 -7 6 -5 L9 9 Q18 19 12 22 Z",
					),
					h.Fill("#293f49"),
					h.Stroke("#122b37"),
					h.StrokeWidth("2"),
				],
				[],
			),
			h.path(
				[
					h.D("M-4 -17 Q-10 -12 -3 -7 L-5 10 Q-9 17 -7 19"),
					h.Fill("none"),
					h.Stroke("#8c9b9f"),
					h.StrokeWidth("3"),
					h.StrokeLinecap("round"),
				],
				[],
			),
		],
	)
}

export const robber = (h: HtmlBuilder<Message>) => artworkView({ art: robberArtwork(), h })

export const robberSvg = () =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="-30 -30 60 60">${artworkSvg(robberArtwork())}</svg>`
