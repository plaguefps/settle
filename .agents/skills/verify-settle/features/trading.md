# Trades

One builder makes every trade. In a room, complete legal setup and roll real dice; a seven must finish first. The acting seat's tab has **Trade** (`#trade-open`) after its roll. Another seat's tab has it on that turn too, while no offer is open, and may then offer only to the acting seat.

`#trade-builder` lists five resources under **You give** and five under **You get**. A press on one (`#trade-give-<resource>`, `#trade-get-<resource>`) adds a card; the minus below it (`…-less`) takes one back. A give button reads `1/3`: one of the three held. A card on one side disables its resource on the other. The bank's rate stands under each resource, such as `3 for 1`. **Cancel** or Escape closes the builder and sends nothing. Any newer view closes it too, and focus then falls to the page body.

## Bank and ports

1. Record your hand from `[data-slot=resources]`. Enter full sets at the bank's rates, of one resource or several; `#bank-offer` then says how many cards the bank gives for them. Enter that many cards to get. **Trade with the bank** (`#trade-bank`) is enabled only then. At 3 for 1, three brick and three ore buy two lumber in one trade.
2. Require the exact payment and the cards bought, the `[data-slot=bank]` counts moving the other way, unchanged pieces and dice, and every other tab showing your card count change by the difference. Your log reads `You traded 4 wool for 1 ore with the bank`; the others read `Seat A traded ...`.
3. Own a settlement or city at an end of a generic port and of a matching resource port. Record 3 for 1 and 2 for 1 payments separately. Roads or nearby buildings grant no rate. Report unobserved exchanges explicitly.

## Players

1. Enter both sides and press **Offer to Seat B** (`#trade-to-B`). No cards move yet. Every log reads `Seat A offered Seat B 1 wool for 1 ore`, with `You` and `you` in the two tabs it concerns. The proposer's tab shows only **Cancel offer** (`#trade-close-proposer`). A third seat's status reads `Seat A is trading with Seat B`, with no buttons.
2. The recipient's tab shows the offer in a framed box with **Accept** (`#trade-accept`), **Counter** (`#trade-counter`) and **Decline** (`#trade-close-recipient`). Focus moves to Decline and the box scrolls into sight. Without the cards it asks for, the box says so and has no Accept.
3. **Counter** opens the builder with the offer's own terms. Change them and press **Offer this to Seat A**. The roles swap and only the first proposer can accept.
4. The log then reads `You accepted`, `Seat B declined`, or `Seat A cancelled the offer`. Only acceptance moves cards, and the bank never changes.

Prove both active-to-opponent and opponent-to-active proposals. Use keyboard-only input for one negotiation and pointer input for another. Include a four-seat response. Keep the launch, doctor, recording, screenshots, transcript, and cleanup required by the parent skill. Never inject hands, dice, state, or events into public proof. Scarcity, capacity and stale replay are separate fixture proof.

`verify-rooms.mjs` (journey `game`) makes bank exchanges in a full room game and records each pair and rate. Its journey `parity` drives a declined, a cancelled, a countered and an accepted offer and records each tab's log. Its journey `solo` trades with bots.
