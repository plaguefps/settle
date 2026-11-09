import type { Message } from "./main"
import type { Board, EdgeId, LatticePoint, VertexId } from "@settle/game-model"
import type { HtmlBuilder } from "foldkit/html"
import { Array, Option } from "effect"
import { robber } from "./art"

const radius = 58

export const project = (point: LatticePoint) => ({
	x: (Math.sqrt(3) / 2) * radius * point.x,
	y: (radius / 2) * point.y,
})

const vertex = (board: Board, id: VertexId) =>
	project(Option.getOrThrow(Array.findFirst(board.vertices, v => v.id === id)).point)

const edge = (board: Board, id: EdgeId) =>
	Option.getOrThrow(Array.findFirst(board.edges, e => e.id === id))

const coordinates = (points: ReadonlyArray<{ readonly x: number; readonly y: number }>) =>
	Array.join(
		Array.map(points, p => `${p.x},${p.y}`),
		" ",
	)

export const boardView = ({
	board,
	topology,
	h,
}: {
	readonly board: Board
	readonly topology: boolean
	readonly h: HtmlBuilder<Message>
}) => {
	const coast = Array.map(board.coast, id => {
		const [a, b] = edge(board, id).vertices
		const p = vertex(board, a)
		const q = vertex(board, b)

		return { x: ((p.x + q.x) / 2) * 1.23, y: ((p.y + q.y) / 2) * 1.23 }
	})

	return h.svg(
		[
			h.ViewBox("-360 -330 720 660"),
			h.Role("img"),
			h.AriaLabel(
				`Generated base board, seed ${board.seed}. 19 terrain hexes, 18 number tokens, 9 ports. Robber on desert.${topology ? " Topology shows 54 vertices and 72 edges." : ""}`,
			),
			h.Class("island"),
		],
		[
			h.title([], ["The island · base board"]),
			h.defs(
				[],
				Array.map(board.hexes, hex =>
					h.clipPath(
						[h.Id(`tile-${hex.id}`)],
						[
							h.polygon(
								[h.Points(coordinates(Array.map(hex.vertices, id => vertex(board, id))))],
								[],
							),
						],
					),
				),
			),
			h.polygon(
				[
					h.Points(coordinates(coast)),
					h.Fill("#113f54"),
					h.Stroke("#0b3043"),
					h.StrokeWidth("20"),
					h.StrokeLinejoin("round"),
				],
				[],
			),
			h.polygon(
				[
					h.Points(coordinates(coast)),
					h.Fill("none"),
					h.Stroke("#6995a2"),
					h.StrokeOpacity(".4"),
					h.StrokeWidth("1.5"),
					h.StrokeLinejoin("round"),
				],
				[],
			),
			...Array.map(board.frames, frame => {
				const p = Array.getUnsafe(coast, board.coast.indexOf(Array.getUnsafe(frame.coast, 0)))

				return h.path(
					[
						h.D(`M${p.x * 0.93} ${p.y * 0.93} L${p.x * 1.025} ${p.y * 1.025}`),
						h.Stroke("#7ca1ad"),
						h.StrokeOpacity(".35"),
						h.StrokeWidth("2"),
					],
					[],
				)
			}),
			...Array.map(board.hexes, hex => {
				const p = project({ x: 2 * hex.axial.q + hex.axial.r, y: 3 * hex.axial.r })
				const points = coordinates(Array.map(hex.vertices, id => vertex(board, id)))

				return h.g(
					[h.DataAttribute("hex", hex.id)],
					[
						h.title(
							[],
							[
								`${hex.face.terrain}${"number" in hex.face ? ` · ${hex.face.number}` : " · robber"}`,
							],
						),
						h.polygon([h.Points(points), h.Fill("#c3ae7c")], []),
						h.image(
							[
								h.Attribute("href", `/terrains/ui_terrain_${hex.face.terrain}.webp`),
								h.X(String(p.x - (256 * Math.sqrt(3) * radius) / 360)),
								h.Y(String(p.y - (208 * 2 * radius) / 400)),
								h.Width(String((512 * Math.sqrt(3) * radius) / 360)),
								h.Height(String((416 * 2 * radius) / 400)),
								h.PreserveAspectRatio("none"),
								h.ClipPath(`url(#tile-${hex.id})`),
							],
							[],
						),
						h.polygon(
							[
								h.Points(points),
								h.Fill("none"),
								h.Stroke("#304b3e"),
								h.StrokeOpacity(".6"),
								h.StrokeWidth("1"),
							],
							[],
						),
						...("number" in hex.face ? [numberToken(hex.face.number, p.x, p.y, h)] : []),
						...(hex.id === board.robber
							? [h.g([h.Transform(`translate(${p.x} ${p.y})`)], [robber(h)])]
							: []),
					],
				)
			}),
			...Array.map(board.ports, port => {
				const [a, b] = edge(board, port.edge).vertices
				const p = vertex(board, a)
				const q = vertex(board, b)
				const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
				const length = Math.hypot(mid.x, mid.y)
				const dx = mid.x / length
				const dy = mid.y / length

				const dock = (v: { readonly x: number; readonly y: number }) =>
					h.line(
						[
							h.X1(String(v.x)),
							h.Y1(String(v.y)),
							h.X2(String(v.x + dx * 25)),
							h.Y2(String(v.y + dy * 25)),
							h.Stroke("#c5ae7a"),
							h.StrokeWidth("6"),
							h.StrokeLinecap("round"),
						],
						[],
					)

				const label = port.trade.kind === "generic" ? "Any" : port.trade.resource

				return h.g(
					[h.DataAttribute("port", port.id)],
					[
						h.title([], [`${label} ${port.trade.ratio}:1 port at ${port.edge}`]),
						dock(p),
						dock(q),
						h.circle(
							[
								h.Cx(String(mid.x + dx * 44)),
								h.Cy(String(mid.y + dy * 44)),
								h.R("21"),
								h.Fill("#efe0b9"),
								h.Stroke("#b99b5e"),
								h.StrokeWidth("2"),
							],
							[],
						),
						h.text(
							[
								h.X(String(mid.x + dx * 44)),
								h.Y(String(mid.y + dy * 44 - 1)),
								h.TextAnchor("middle"),
								h.FontSize("13"),
								h.FontWeight("750"),
								h.Fill("#17313d"),
							],
							[`${port.trade.ratio}:1`],
						),
						h.text(
							[
								h.X(String(mid.x + dx * 44)),
								h.Y(String(mid.y + dy * 44 + 11)),
								h.TextAnchor("middle"),
								h.FontSize("8"),
								h.Fill("#17313d"),
							],
							[label],
						),
					],
				)
			}),
			...(topology
				? [
						h.g(
							[h.Class("topology"), h.DataAttribute("topology", "true")],
							[
								...Array.map(board.edges, e => {
									const [a, b] = e.vertices
									const p = vertex(board, a)
									const q = vertex(board, b)

									return h.line(
										[
											h.DataAttribute("edge", e.id),
											h.X1(String(p.x)),
											h.Y1(String(p.y)),
											h.X2(String(q.x)),
											h.Y2(String(q.y)),
											h.Stroke("#f9f1c6"),
											h.StrokeWidth("3"),
											h.StrokeDasharray("5 4"),
										],
										[],
									)
								}),
								...Array.map(board.vertices, v => {
									const p = project(v.point)

									return h.circle(
										[
											h.DataAttribute("vertex", v.id),
											h.Cx(String(p.x)),
											h.Cy(String(p.y)),
											h.R("4"),
											h.Fill("#113f54"),
											h.Stroke("#fff8dc"),
											h.StrokeWidth("2"),
										],
										[h.title([], [v.id])],
									)
								}),
							],
						),
					]
				: []),
		],
	)
}

const numberToken = (number: number, x: number, y: number, h: HtmlBuilder<Message>) => {
	const pips = 6 - Math.abs(7 - number)
	const ink = number === 6 || number === 8 ? "#ad382b" : "#30342b"

	return h.g(
		[h.Transform(`translate(${x} ${y})`), h.DataAttribute("number-token", String(number))],
		[
			h.circle([h.Cy("2"), h.R("20"), h.Fill("#172d24"), h.Opacity(".25")], []),
			h.circle([h.R("20"), h.Fill("#f3e5bd"), h.Stroke("#b39a63"), h.StrokeWidth("1.5")], []),
			h.circle([h.R("17"), h.Fill("none"), h.Stroke("#d5bd86"), h.StrokeWidth(".7")], []),
			h.text(
				[
					h.Y("5"),
					h.TextAnchor("middle"),
					h.FontFamily("Georgia, serif"),
					h.FontSize("25"),
					h.FontWeight("700"),
					h.Fill(ink),
				],
				[String(number)],
			),
			...Array.makeBy(pips, i =>
				h.circle(
					[h.Cx(String((i - (pips - 1) / 2) * 4.8)), h.Cy("12"), h.R("1.5"), h.Fill(ink)],
					[],
				),
			),
		],
	)
}
