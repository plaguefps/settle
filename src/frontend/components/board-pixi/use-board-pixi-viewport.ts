import { useCallback, useEffect, useRef, useState } from "react"
import { viewportPointFromElement } from "@/frontend/components/board/board-pick"
import {
	createInitialBoardView,
	type BoardViewState,
	viewportToBoard,
	zoomAboutPoint,
} from "@/frontend/components/board/board-view-state"

const WHEEL_ZOOM_FACTOR = 1.08
const DRAG_CLICK_THRESHOLD_PX = 6

type DragState = {
	pointerId: number
	startClientX: number
	startClientY: number
	startPanX: number
	startPanY: number
	didPan: boolean
}

/** Pan/zoom input for the Pixi board viewport div. */
export function useBoardPixiViewport() {
	const viewportRef = useRef<HTMLDivElement>(null)
	const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
	const [view, setView] = useState<BoardViewState>({ panX: 0, panY: 0, zoom: 1 })
	const viewRef = useRef(view)

	useEffect(() => {
		viewRef.current = view
	}, [view])

	const userAdjustedViewRef = useRef(false)
	const dragRef = useRef<DragState | null>(null)
	const pendingClickRef = useRef<{ clientX: number; clientY: number } | null>(null)

	useEffect(() => {
		const el = viewportRef.current
		if (!el) return

		const measure = () => {
			const { width, height } = el.getBoundingClientRect()
			const w = Math.max(1, Math.floor(width))
			const h = Math.max(1, Math.floor(height))
			setViewportSize(prev =>
				prev.width === w && prev.height === h ? prev : { width: w, height: h },
			)
		}

		measure()
		const ro = new ResizeObserver(measure)
		ro.observe(el)
		return () => ro.disconnect()
	}, [])

	useEffect(() => {
		if (viewportSize.width <= 0 || viewportSize.height <= 0) return
		if (!userAdjustedViewRef.current) {
			setView(createInitialBoardView(viewportSize.width, viewportSize.height))
		}
	}, [viewportSize.width, viewportSize.height])

	const clientToViewport = useCallback((clientX: number, clientY: number) => {
		const el = viewportRef.current
		if (!el) return null
		return viewportPointFromElement(el, clientX, clientY)
	}, [])

	const resetView = useCallback(() => {
		if (viewportSize.width <= 0) return
		userAdjustedViewRef.current = false
		setView(createInitialBoardView(viewportSize.width, viewportSize.height))
	}, [viewportSize.width, viewportSize.height])

	const handleWheel = useCallback(
		(e: React.WheelEvent<HTMLDivElement>) => {
			e.preventDefault()
			const pt = clientToViewport(e.clientX, e.clientY)
			if (!pt || viewportSize.width <= 0) return

			const delta = e.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR
			userAdjustedViewRef.current = true
			setView(prev =>
				zoomAboutPoint(
					prev,
					pt.x,
					pt.y,
					viewportSize.width,
					viewportSize.height,
					prev.zoom * delta,
				),
			)
		},
		[clientToViewport, viewportSize.width, viewportSize.height],
	)

	const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0 && e.button !== 1) return
		const el = viewportRef.current
		if (!el) return

		e.preventDefault()
		el.setPointerCapture(e.pointerId)
		dragRef.current = {
			pointerId: e.pointerId,
			startClientX: e.clientX,
			startClientY: e.clientY,
			startPanX: viewRef.current.panX,
			startPanY: viewRef.current.panY,
			didPan: false,
		}
		pendingClickRef.current = e.button === 0 ? { clientX: e.clientX, clientY: e.clientY } : null
		el.style.cursor = "grabbing"
	}, [])

	const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== e.pointerId) return

		const dx = e.clientX - drag.startClientX
		const dy = e.clientY - drag.startClientY

		if (!drag.didPan && Math.hypot(dx, dy) > DRAG_CLICK_THRESHOLD_PX) {
			drag.didPan = true
			pendingClickRef.current = null
		}

		if (!drag.didPan) return

		userAdjustedViewRef.current = true
		setView(prev => ({ ...prev, panX: drag.startPanX + dx, panY: drag.startPanY + dy }))
	}, [])

	const endDrag = useCallback((pointerId: number) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== pointerId) return null

		const el = viewportRef.current
		if (el) {
			el.releasePointerCapture(pointerId)
			el.style.cursor = "grab"
		}

		const pending = pendingClickRef.current
		dragRef.current = null
		pendingClickRef.current = null
		return pending && !drag.didPan ? pending : null
	}, [])

	const handlePointerUp = useCallback(
		(e: React.PointerEvent<HTMLDivElement>) => endDrag(e.pointerId),
		[endDrag],
	)

	const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
		if (dragRef.current?.pointerId !== e.pointerId) return
		dragRef.current = null
		pendingClickRef.current = null
		const el = viewportRef.current
		if (el) el.style.cursor = "grab"
	}, [])

	const boardPointFromClient = useCallback(
		(clientX: number, clientY: number) => {
			const pt = clientToViewport(clientX, clientY)
			if (!pt || viewportSize.width <= 0) return null
			return viewportToBoard(pt.x, pt.y, viewportSize.width, viewportSize.height, viewRef.current)
		},
		[clientToViewport, viewportSize.width, viewportSize.height],
	)

	return {
		viewportRef,
		viewportSize,
		view,
		viewRef,
		resetView,
		handleWheel,
		handlePointerDown,
		handlePointerMove,
		handlePointerUp,
		handlePointerCancel,
		boardPointFromClient,
	}
}
