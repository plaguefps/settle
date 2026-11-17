# Bank and owned-port exchanges

> Hot-seat at `/` goes away in a later PR (M7-3). Use the online section below for new runs.

Use public `/` after legal setup and a real roll. Read the active hand, bank, dice, owned building locations, and **Bank or owned-port exchange** options. Record before and after all five counts.

1. Choose an available give/receive pair. Require the displayed payment and receipt. Confirm **Exchange cards** by keyboard or pointer. Require exact outgoing payment, one incoming card, opposite bank deltas, unchanged pieces and dice, and a concrete log entry.
2. Require selection to clear and focus to return to `#maritime-pair`. Choose another pair for repeated exchange. End turn and require the next seat's Roll dice. Build remains available when affordable.
3. Through legal setup, own a generic port endpoint and a matching resource port endpoint. Gather cards with real rolls. Record 3:1 and 2:1 payments separately. Report unobserved exchanges explicitly. Roads or nearby buildings grant no access.
4. Read disabled option reasons for insufficient cards, empty bank, or exhausted turn capacity. Scarcity and revision exhaustion can use labeled deterministic fixtures; these do not pass public play.
5. Restart, seat-count change, and New board clear selection. Pending board generation suppresses submissions. Seven decisions have no exchange selector; resolved seven actions restore it.

Never inject hands, dice, state, events, or custom-element projections into public proof. Engine tests cover both endpoints, cities, ownership exclusions, scarcity, stale attempts, and revision limits. Story and Scene tests cover captured controls and reset guards.

## Online

Only the acting seat's tab has **Bank or owned-port exchange**. Choose a pair, read `Pay N give. Receive 1 receive.`, and confirm **Exchange cards**. The acting tab's own resources change by the payment and receipt, every other tab sees the acting seat's card count change by `1 - N`, and the selector clears. Every tab logs `Seat X traded N give for 1 receive.`, with N read from the public bank. `verify-online.mjs` (journey `game`) executes exchanges in a full room game and records each pair and rate.
