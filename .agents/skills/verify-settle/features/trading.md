# Trades

One builder makes every trade. In a room, complete legal setup and roll real dice; a seven must finish first. The acting seat's tab has **Trade** (`#trade-open`) after its roll. Pressing a card in the hand (`#hand-<resource>`) opens the same mat with that card on it.

`#trade-builder` lists the resources you hold under **You give** and all five under **You get**. A press on one (`#trade-give-<resource>`, `#trade-get-<resource>`) adds a card, and holding it adds more; the minus below it (`…-less`) or a right click on it takes one back. The number between them is a text box (`…-count`) and each card's one Tab stop: type a count there, or press Up and Down. It rolls to its new value. A card on one side disables its resource on the other. The bank's rate stands under each resource, such as `3:1`. **Never mind** (`#trade-cancel`) or Escape closes the mat and sends nothing, as does dragging the sheet down on a phone. Any newer view closes it too.

## Bank and ports

1. Record your hand from `[data-slot=resources]`. Enter full sets at the bank's rates, of one resource or several; `#bank-offer` then says how many cards the bank gives for them. Enter that many cards to get. **Trade with the bank** (`#trade-bank`) is enabled only then. At 3 for 1, three brick and three ore buy two lumber in one trade.
2. Require the exact payment and the cards bought, the `[data-slot=bank]` counts moving the other way, unchanged pieces and dice, and every other tab showing your card count change by the difference. Your log reads `You traded 4 wool for 1 ore with the bank`; the others read `Red traded ...`.
3. Own a settlement or city at an end of a generic port and of a matching resource port. Record 3 for 1 and 2 for 1 payments separately. Roads or nearby buildings grant no rate. Report unobserved exchanges explicitly.

## Players

1. Enter both sides and press **Offer to everyone** (`#trade-offer`). No cards move yet. Every log reads `Red offered 1 wool for 1 ore`, with `You` in the proposer's tab. The proposer's hand is covered by the offer and **Take it back** (`#trade-close-proposer`), which dragging the offer down does too, and each other player's place shows their answer, or three dots while they think.
2. Every other tab shows the offer on a mat over its own hand (`[data-slot=trade-slip]` in `#offer-<seat>`), which on a phone is a sheet. Its band has the proposer's paint and reads `Red wants to trade`, and the bar under it (`[data-slot=offer-clock]`) drains with the clock that ends first. **You get** and **You give** show the cards, more than three of a kind or many kinds as one card with a count. The kinds asked for rise in the hand (`[data-wanted=true]`), edged in the same paint. It has **Accept** (`#trade-accept`), **Counter** (`#trade-counter`) and **Decline** (`#trade-close-recipient`), and focus moves to Decline. A card you lack is a dashed place (`[data-slot=missing-card]`), a line says what is missing (`[data-slot=lacking]`, such as `You have no lumber to give.`), and there is no Accept. Dragging the mat down declines the offer and puts it away; the next offer comes up again. Once you have answered, the mat shrinks to a slip that says so (`[data-slot=trade-status]`) with the answers still open to you, and the drag only puts it away.
3. **Counter** opens the mat with the offer's own terms. Change them and press **Send counter** (`#trade-send-counter`). The proposer can take it, counter it, or leave it.
4. The logs read `Blue accepted the offer`, `Blue declined`, `Blue countered: ...`, or `Red cancelled the offer`. The trade is made when the proposer presses **Trade with Blue** (`#trade-confirm-B`). Only that moves cards, and the bank never changes.

Use keyboard-only input for one negotiation and pointer input for another. Include a four-seat response. Keep the launch, doctor, recording, screenshots, transcript, and cleanup required by the parent skill. Never inject hands, dice, state, or events into public proof. Scarcity, capacity and stale replay are separate fixture proof.

`verify-rooms.mjs` (journey `game`) makes bank exchanges in a full room game and records each pair and rate. Its journey `parity` drives a declined, a cancelled, a countered and an accepted offer and records each tab's log. Its journey `solo` trades with bots.
