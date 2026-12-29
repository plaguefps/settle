---- MODULE Seven ----
EXTENDS Naturals, Sequences, TLC
Owing0 == {1,2}
VARIABLES phase, owing, times, hands, bank, opened, victim, locked, revision, request, stolen
vars == <<phase, owing, times, hands, bank, opened, victim, locked, revision, request, stolen>>
Init == /\ phase = "discarding" /\ owing = Owing0 /\ times = <<0,0,0>>
        /\ hands = <<8,8,0>> /\ bank = 0 /\ opened = 0 /\ victim = 0 /\ locked = 0
        /\ revision = 0 /\ request = 0 /\ stolen = 0
Discard(s, t) == /\ phase = "discarding" /\ s \in owing /\ t = opened
                 /\ hands' = [hands EXCEPT ![s] = @ - 4] /\ bank' = bank + 4
                 /\ times' = [times EXCEPT ![s] = @ + 1] /\ owing' = owing \ {s}
                 /\ revision' = revision + 1
                 /\ phase' \in IF owing' = {} THEN {"moving-robber","ready"} ELSE {phase}
                 /\ UNCHANGED <<opened,victim,locked,request,stolen>>
Take(v) == /\ v \in {1,2}
           /\ victim' = v /\ locked' = v /\ phase' = "theft-pending"
           /\ revision' = revision + 1 /\ request' = revision + 1
           /\ UNCHANGED <<owing,times,hands,bank,opened,stolen>>
Move == /\ phase = "moving-robber" /\ phase' \in {"choosing-victim","ready"}
        /\ UNCHANGED <<owing,times,hands,bank,opened,victim,locked,revision,request,stolen>>
MoveAndTake(v) == phase = "moving-robber" /\ Take(v)
Choose(v) == phase = "choosing-victim" /\ Take(v)
Fail == /\ phase = "theft-pending" /\ phase' = "theft-failed" /\ revision' = revision + 1
        /\ UNCHANGED <<owing,times,hands,bank,opened,victim,locked,request,stolen>>
Retry == /\ phase = "theft-failed" /\ revision < 5
         /\ phase' = "theft-pending" /\ revision' = revision + 1 /\ request' = revision + 1
         /\ UNCHANGED <<owing,times,hands,bank,opened,victim,locked,stolen>>
Draw(r) == /\ phase = "theft-pending" /\ r = request
           /\ hands' = [hands EXCEPT ![victim] = @ - 1, ![3] = @ + 1]
           /\ stolen' = stolen + 1 /\ phase' = "ready"
           /\ UNCHANGED <<owing,times,bank,opened,victim,locked,revision,request>>
Idle == UNCHANGED vars
Next == (\E s \in 1..3, t \in 0..2: Discard(s, t)) \/ Move
        \/ (\E v \in {1,2}: MoveAndTake(v) \/ Choose(v))
        \/ Fail \/ Retry \/ (\E r \in 0..5: Draw(r)) \/ Idle
SimultaneousAndConserved ==
    /\ hands[1] + hands[2] + hands[3] + bank = 16
    /\ \A s \in 1..3: times[s] <= 1
    /\ \A s \in Owing0: (s \in owing) <=> (times[s] = 0)
    /\ times[3] = 0 /\ owing \subseteq Owing0
    /\ bank = 4 * (times[1] + times[2]) /\ revision >= times[1] + times[2]
    /\ (phase # "discarding" => owing = {})
    /\ victim = locked /\ stolen <= 1
====
