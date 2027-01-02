---- MODULE Session ----
EXTENDS Naturals, TLC
\* `phase`, `step`, `rolled`, and `draw` are the room's working state inside one event.
\* `stored` is the last saved record, the only state any socket's view is projected from.
VARIABLES phase, seats, step, rolled, draw, busy, paidBeforeRoll, stored
vars == <<phase, seats, step, rolled, draw, busy, paidBeforeRoll, stored>>
Record == [phase |-> phase, step |-> step, draw |-> draw]
Init == /\ phase = "lobby" /\ seats = 1 /\ step = 0 /\ rolled = FALSE
        /\ draw = "none" /\ busy = FALSE /\ paidBeforeRoll = FALSE
        /\ stored = [phase |-> "lobby", step |-> 0, draw |-> "none"]
\* The input gate admits the next event only after the previous one saved.
Claim == /\ ~busy /\ phase = "lobby" /\ seats < 4 /\ seats' = seats + 1 /\ busy' = TRUE
         /\ UNCHANGED <<phase, step, rolled, draw, paidBeforeRoll, stored>>
Start == /\ ~busy /\ phase = "lobby" /\ seats \in {3, 4}
         /\ phase' = "placing" /\ busy' = TRUE
         /\ UNCHANGED <<seats, step, rolled, draw, paidBeforeRoll, stored>>
\* The final placement starts the game in the same step; the new game waits on its deck.
Place == /\ ~busy /\ phase = "placing" /\ step < 4 * seats
         /\ step' = step + 1 /\ busy' = TRUE
         /\ IF step + 1 = 4 * seats
            THEN phase' = "playing" /\ draw' = "deck"
            ELSE UNCHANGED <<phase, draw>>
         /\ UNCHANGED <<seats, rolled, paidBeforeRoll, stored>>
Roll == /\ ~busy /\ phase = "playing" /\ ~rolled
        /\ draw' = "dice" /\ busy' = TRUE
        /\ UNCHANGED <<phase, seats, step, rolled, paidBeforeRoll, stored>>
\* `settle` resolves each pending draw with room entropy before anything is saved.
Settle == /\ busy /\ draw # "none" /\ draw' = "none"
          /\ rolled' = (rolled \/ draw = "dice")
          /\ UNCHANGED <<phase, seats, step, busy, paidBeforeRoll, stored>>
Build == /\ ~busy /\ phase = "playing" /\ rolled
         /\ paidBeforeRoll' = (paidBeforeRoll \/ ~rolled) /\ busy' = TRUE
         /\ UNCHANGED <<phase, seats, step, rolled, draw, stored>>
EndTurn == /\ ~busy /\ phase = "playing" /\ rolled
           /\ rolled' = FALSE /\ busy' = TRUE
           /\ UNCHANGED <<phase, seats, step, draw, paidBeforeRoll, stored>>
\* A score-qualified own action, including a before-roll Knight; points are not computed.
Win == /\ ~busy /\ phase = "playing" /\ phase' = "finished" /\ busy' = TRUE
       /\ UNCHANGED <<seats, step, rolled, draw, paidBeforeRoll, stored>>
Save == /\ busy /\ draw = "none" /\ stored' = Record /\ busy' = FALSE
        /\ UNCHANGED <<phase, seats, step, rolled, draw, paidBeforeRoll>>
Idle == UNCHANGED vars
Next == Claim \/ Start \/ Place \/ Roll \/ Settle \/ Build \/ EndTurn \/ Win \/ Save \/ Idle
StoredRoomIsSettled ==
    /\ stored.draw = "none"
    /\ (stored.phase = "placing" => stored.step < 4 * seats)
    /\ (stored.phase \in {"playing", "finished"} => stored.step = 4 * seats)
    /\ ~paidBeforeRoll
====
