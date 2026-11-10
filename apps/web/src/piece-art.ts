import { artwork, artworkSvg } from "./terrain-art"

export const pieceArtwork = ({
	kind,
	color,
}: {
	readonly kind: "road" | "settlement" | "city"
	readonly color: string
}) => {
	const h = artwork
	const outline = [h.Stroke("#17313d"), h.StrokeWidth("1.5"), h.StrokeLinejoin("round")]

	if (kind === "road") {
		return h.g(
			[],
			[
				h.path([...outline, h.Fill(color), h.D("M-27 -5 L22 -5 L29 0 L29 9 L-22 9 L-27 4 Z")], []),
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
			h.path([...outline, h.Fill(color), h.D(front)], []),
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
			h.path([...outline, h.Fill(color), h.D(side)], []),
			h.path([h.Fill("#000"), h.Opacity(".2"), h.D(side)], []),
			h.path(
				[
					...outline,
					h.Fill(color),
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

export type PieceKind = Parameters<typeof pieceArtwork>[0]["kind"]

export const pieceSvg = ({ kind, color }: { readonly kind: PieceKind; readonly color: string }) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="184" height="152" viewBox="-40 -46 92 76">${artworkSvg(pieceArtwork({ kind, color }))}</svg>`
