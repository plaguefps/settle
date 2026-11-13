---- MODULE Development ----
EXTENDS Naturals, TLC
VARIABLES timing, activity, used, plays, ready, fresh, playedFresh, turns, won
vars == <<timing,activity,used,plays,ready,fresh,playedFresh,turns,won>>
Init == /\ timing = "before-roll" /\ activity = "ready" /\ used = FALSE
        /\ plays = 0 /\ ready = 2 /\ fresh = 0 /\ playedFresh = FALSE
        /\ turns = 0 /\ won = FALSE
Roll == /\ ~won /\ timing = "before-roll" /\ activity = "ready"
        /\ timing' = "after-roll"
        /\ UNCHANGED <<activity,used,plays,ready,fresh,playedFresh,turns,won>>
Buy == /\ ~won /\ timing = "after-roll" /\ activity = "ready" /\ fresh = 0
       /\ fresh' = 1
       /\ UNCHANGED <<timing,activity,used,plays,ready,playedFresh,turns,won>>
Play(source) == /\ ~won /\ activity = "ready" /\ ~used /\ source = "ready" /\ ready > 0
        /\ used' = TRUE /\ plays' = plays + 1 /\ ready' = ready - 1
        /\ playedFresh' = (source = "new")
        /\ activity' \in {"ready","moving-robber","two-free-roads"}
        /\ UNCHANGED <<timing,fresh,turns,won>>
Continue == /\ ~won /\ activity # "ready"
            /\ activity' = IF activity = "two-free-roads" THEN "one-free-road" ELSE "ready"
            /\ UNCHANGED <<timing,used,plays,ready,fresh,playedFresh,turns,won>>
EndTurn == /\ ~won /\ timing = "after-roll" /\ activity = "ready" /\ turns < 1
           /\ turns' = turns + 1 /\ ready' = ready + fresh /\ fresh' = 0
           /\ timing' = "before-roll" /\ used' = FALSE /\ plays' = 0
           /\ UNCHANGED <<activity,playedFresh,won>>
Win == /\ ~won /\ activity = "ready" /\ won' = TRUE
       /\ UNCHANGED <<timing,activity,used,plays,ready,fresh,playedFresh,turns>>
Idle == UNCHANGED vars
Next == Roll \/ Buy \/ (\E source \in {"ready","new"}: Play(source)) \/ Continue \/ EndTurn \/ Win \/ Idle
OncePerTurn == plays <= 1 /\ ~playedFresh
====
