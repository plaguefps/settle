---- MODULE Session ----
EXTENDS Naturals, TLC
VARIABLES phase, step, seats, rolled, paidBeforeRoll, setupRetained
vars == <<phase,step,seats,rolled,paidBeforeRoll,setupRetained>>
Init == /\ phase = "placing" /\ seats \in {3,4} /\ step = 0
        /\ rolled = FALSE /\ paidBeforeRoll = FALSE /\ setupRetained = TRUE
Place == /\ phase = "placing" /\ step < 4*seats
         /\ step' = step + 1
         /\ phase' = IF step + 1 = 4*seats THEN "deck-pending" ELSE "placing"
         /\ setupRetained' = (step + 1 # 4*seats)
         /\ UNCHANGED <<seats,rolled,paidBeforeRoll>>
DeckComplete == /\ phase = "deck-pending" /\ phase' = "before-roll"
                /\ UNCHANGED <<step,seats,rolled,paidBeforeRoll,setupRetained>>
DeckFail == /\ phase = "deck-pending" /\ phase' = "deck-failed"
            /\ UNCHANGED <<step,seats,rolled,paidBeforeRoll,setupRetained>>
Retry == /\ phase = "deck-failed" /\ phase' = "deck-pending"
         /\ UNCHANGED <<step,seats,rolled,paidBeforeRoll,setupRetained>>
Roll == /\ phase = "before-roll" /\ phase' = "roll-pending"
        /\ UNCHANGED <<step,seats,rolled,paidBeforeRoll,setupRetained>>
RollComplete == /\ phase = "roll-pending" /\ phase' = "after-roll" /\ rolled' = TRUE
                /\ UNCHANGED <<step,seats,paidBeforeRoll,setupRetained>>
RollFail == /\ phase = "roll-pending" /\ phase' = "before-roll"
            /\ UNCHANGED <<step,seats,rolled,paidBeforeRoll,setupRetained>>
Build == /\ phase = "after-roll" /\ paidBeforeRoll' = ~rolled
         /\ UNCHANGED <<phase,step,seats,rolled,setupRetained>>
EndTurn == /\ phase = "after-roll" /\ phase' = "before-roll" /\ rolled' = FALSE
           /\ UNCHANGED <<step,seats,paidBeforeRoll,setupRetained>>
Win == /\ phase \in {"before-roll","after-roll"} /\ phase' = "finished"
       /\ UNCHANGED <<step,seats,rolled,paidBeforeRoll,setupRetained>>
Idle == UNCHANGED vars
Next == Place \/ DeckComplete \/ DeckFail \/ Retry \/ Roll \/ RollComplete \/ RollFail \/ Build \/ EndTurn \/ Win \/ Idle
AtomicHandoffAndTiming == /\ (phase # "placing" => ~setupRetained /\ step = 4*seats)
                          /\ ~paidBeforeRoll
====
