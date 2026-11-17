# Bank and owned-port exchanges

Use a room after legal setup and a real roll. Only the acting seat's tab has **Bank or owned-port exchange**. In that tab read its own hand, the bank, dice, owned building locations, and the exchange options. Record before and after all five counts.

1. Choose an available give/receive pair. Read `Pay N give. Receive 1 receive.` Confirm **Exchange cards** by keyboard or pointer. Require exact outgoing payment, one incoming card, opposite bank deltas, unchanged pieces and dice. Every other tab sees the acting seat's card count change by `1 - N`. Every tab logs `Seat X traded N give for 1 receive.`, with N read from the public bank.
2. Require selection to clear. Choose another pair for repeated exchange. End turn and require the next seat's Roll dice. Build remains available when affordable.
3. Through legal setup, own a generic port endpoint and a matching resource port endpoint. Gather cards with real rolls. Record 3:1 and 2:1 payments separately. Report unobserved exchanges explicitly. Roads or nearby buildings grant no access.
4. Read disabled option reasons for insufficient cards, empty bank, or exhausted turn capacity. Scarcity and revision exhaustion use labeled deterministic tests; these do not pass public play.
5. Seven decisions have no exchange selector; resolved seven actions restore it.

Never inject hands, dice, state, events, or custom-element projections into public proof. Engine tests cover both endpoints, cities, ownership exclusions, scarcity, stale attempts, and revision limits. Online Story and Scene tests cover captured controls. `verify-online.mjs` (journey `game`) executes exchanges in a full room game and records each pair and rate.
