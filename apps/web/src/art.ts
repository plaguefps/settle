import { artwork, artworkSvg } from "./terrain-art"

export const colors = [
	{ name: "Red", value: "#bf473c" },
	{ name: "Blue", value: "#427ca5" },
	{ name: "Orange", value: "#e48a35" },
	{ name: "White", value: "#ede8d9" },
] as const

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

export const robberSvg = () =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="-30 -30 60 60">${artworkSvg(robberArtwork())}</svg>`
