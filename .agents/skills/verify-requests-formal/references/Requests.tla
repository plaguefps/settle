---- MODULE Requests ----
EXTENDS Naturals, TLC
VARIABLES phase, generation, revision, requestGen, requestRev, obsoleteAccepted
vars == <<phase, generation, revision, requestGen, requestRev, obsoleteAccepted>>
Init == /\ phase = "ready" /\ generation = 0 /\ revision = 0
        /\ requestGen = 0 /\ requestRev = 0 /\ obsoleteAccepted = FALSE
Request == /\ phase = "ready" /\ revision < 3
           /\ phase' = "pending" /\ revision' = revision + 1
           /\ requestGen' = generation /\ requestRev' = revision + 1
           /\ UNCHANGED <<generation, obsoleteAccepted>>
Complete(g, r) == /\ phase = "pending" /\ g = requestGen /\ r = requestRev
                 /\ phase' = "ready" /\ revision' = revision + 1
                 /\ obsoleteAccepted' = (obsoleteAccepted \/ g # generation \/ r # revision)
                 /\ UNCHANGED <<generation, requestGen, requestRev>>
Fail == /\ phase = "pending" /\ phase' = "failed" /\ revision' = revision + 1
        /\ UNCHANGED <<generation, requestGen, requestRev, obsoleteAccepted>>
Retry == /\ phase = "failed" /\ revision < 3
         /\ phase' = "pending" /\ revision' = revision + 1
         /\ requestGen' = generation /\ requestRev' = revision + 1
         /\ UNCHANGED <<generation, obsoleteAccepted>>
Restart == /\ generation < 1 /\ generation' = generation + 1
           /\ revision' = 0 /\ phase' = "ready"
           /\ UNCHANGED <<requestGen, requestRev, obsoleteAccepted>>
Idle == UNCHANGED vars
Next == Request \/ (\E g \in 0..1, r \in 0..4 : Complete(g,r)) \/ Fail \/ Retry \/ Restart \/ Idle
CurrentRequestOnly == ~obsoleteAccepted
====
