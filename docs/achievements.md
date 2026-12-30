# Achievements

`/achievements` shows every badge there is. The game does not track or award them yet. This page keeps the rules agreed for when it does. The list, with names, requirements and tier counts, is `apps/web/src/lib/achievements.ts`.

## Which games count

- The game starts with at least three real players. Guests count and bots do not. It still counts if a bot takes over a seat later.
- It uses the standard rules: 10 points to win, a card limit of 7 and no friendly robber. The bank may be hidden and the turn timer may be anything.
- Only a signed-in player earns achievements, and only for moves they make themselves. A move the room or a bot makes for them earns nothing.

## Tiers

Bronze, silver, gold, platinum and diamond, the highest. Only what adds up over many games has tiers. Anything whose tiers could all be reached in one game is earned once instead.

Secret achievements are for bad luck, and stay a mystery until earned.

## Exact rules

The requirements on the page are short. These are the ones that need more:

| Achievement           | Rule                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Dark Horse            | At some moment you were alone in last place while an opponent had 7 or more points. All points count, hidden ones too. |
| Ace Up the Sleeve     | Counts games won with at least one hidden victory point card.                                                          |
| No Medals Needed      | Only what you hold when the game ends matters.                                                                         |
| Stolen Crown          | The opponent held the award until the turn you win.                                                                    |
| True Colors           | One win with each seat color, over any number of games.                                                                |
| Road Closed           | The settlement cuts the road, and its owner loses Longest Road.                                                        |
| Playing the Numbers   | Eight different numbers beside your buildings at the same time.                                                        |
| Hot Streak, Dry Spell | Rolls in a row by anyone. A 7 gives nothing, so it ends a Hot Streak and adds to a Dry Spell.                          |
| Hot Goods             | The build was impossible without the stolen card, and happens in the same turn.                                        |
| Perfect Timing        | The Knight moves the robber off a hex with your building before you roll, and that turn's roll is its number.          |
| Stakeout              | You moved the robber there, and the number comes up twice before it moves again.                                       |
| Give and Take         | Trade the resource to a player, then take the same resource back with Monopoly in the same turn.                       |
| Just What I Needed    | Both cards go into one build or one development card in the same turn.                                                 |
| Fast Lane             | The two free roads are what gain you Longest Road.                                                                     |
| Silver Tongue         | You give exactly 1 card and receive 3 or more.                                                                         |
| Self-Made             | Bank and harbor trades are allowed.                                                                                    |
| Open for Business     | Trades with players, the bank and harbors. Counts the cards given and the cards received.                              |
| Import/Export         | Only trades at a harbor you have a building on. Counts the cards given and the cards received.                         |
| Harvest Festival      | Only cards from dice rolls.                                                                                            |
