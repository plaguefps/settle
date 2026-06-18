import type { Resource, ResourceHand } from "@/shared/game/types"
import type { TradeOfferId } from "@/shared/types/ids"
import { useCallback, useState } from "react"
import { emptyTradeHand } from "@/frontend/components/game-room/trade-resource-area"

function resetTradeState() {
	return {
		give: emptyTradeHand(),
		receive: emptyTradeHand(),
		offerAny: false,
		requestAny: false,
		counterParentId: null as TradeOfferId | null,
	}
}

/** Trade panel state for the playing-phase dock. */
export function useTradeDockState() {
	const [tradeOpen, setTradeOpen] = useState(false)
	const [tradeGive, setTradeGive] = useState<ResourceHand>(() => emptyTradeHand())
	const [tradeReceive, setTradeReceive] = useState<ResourceHand>(() => emptyTradeHand())
	const [offerAny, setOfferAny] = useState(false)
	const [requestAny, setRequestAny] = useState(false)
	const [counterParentId, setCounterParentId] = useState<TradeOfferId | null>(null)

	const closeTrade = useCallback(() => {
		setTradeOpen(false)
		const reset = resetTradeState()
		setTradeGive(reset.give)
		setTradeReceive(reset.receive)
		setOfferAny(reset.offerAny)
		setRequestAny(reset.requestAny)
		setCounterParentId(reset.counterParentId)
	}, [])

	const onReceiveClick = useCallback(
		(resource: Resource) => {
			if (requestAny) return
			setTradeReceive(prev => {
				if ((tradeGive[resource] ?? 0) > 0) return prev
				return {
					...prev,
					[resource]: (prev[resource] ?? 0) + 1,
				}
			})
		},
		[requestAny, tradeGive],
	)

	const onHandGiveClick = useCallback(
		(hand: ResourceHand, resource: Resource) => {
			if (offerAny) return
			const inHand = (hand[resource] ?? 0) - (tradeGive[resource] ?? 0)
			if (inHand <= 0) return
			if ((tradeReceive[resource] ?? 0) > 0) return
			setTradeGive(prev => ({
				...prev,
				[resource]: (prev[resource] ?? 0) + 1,
			}))
		},
		[offerAny, tradeGive, tradeReceive],
	)

	const handleMysteryGive = useCallback(() => {
		setOfferAny(v => {
			if (!v) setTradeGive(emptyTradeHand())
			return !v
		})
	}, [])

	const handleMysteryRequest = useCallback(() => {
		setRequestAny(v => {
			if (!v) setTradeReceive(emptyTradeHand())
			return !v
		})
	}, [])

	const handleRemoveFromGive = useCallback((r: Resource) => {
		setTradeGive(prev => {
			const c = prev[r] ?? 0
			if (c <= 0) return prev
			return { ...prev, [r]: c - 1 }
		})
	}, [])

	const handleRemoveFromReceive = useCallback((r: Resource) => {
		setTradeReceive(prev => {
			const c = prev[r] ?? 0
			if (c <= 0) return prev
			return { ...prev, [r]: c - 1 }
		})
	}, [])

	const handleCounter = useCallback((parentId: TradeOfferId | null) => {
		setCounterParentId(parentId)
		const reset = resetTradeState()
		setTradeGive(reset.give)
		setTradeReceive(reset.receive)
		setOfferAny(reset.offerAny)
		setRequestAny(reset.requestAny)
		setTradeOpen(true)
	}, [])

	return {
		tradeOpen,
		setTradeOpen,
		tradeGive,
		tradeReceive,
		offerAny,
		requestAny,
		counterParentId,
		closeTrade,
		onReceiveClick,
		onHandGiveClick,
		handleMysteryGive,
		handleMysteryRequest,
		handleRemoveFromGive,
		handleRemoveFromReceive,
		handleCounter,
	}
}
