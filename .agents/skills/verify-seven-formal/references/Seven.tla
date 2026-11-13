---- MODULE Seven ----
EXTENDS Naturals, Sequences, TLC
VARIABLES phase, queue, discarded, hands, bank, victim, locked, revision, request, stolen
vars == <<phase, queue, discarded, hands, bank, victim, locked, revision, request, stolen>>
Init == /\ phase = "discarding" /\ queue = <<1,2>> /\ discarded = <<>>
        /\ hands = <<8,8,0>> /\ bank = 0 /\ victim = 0 /\ locked = 0
        /\ revision = 0 /\ request = 0 /\ stolen = 0
Discard == /\ phase = "discarding"
           /\ hands' = [hands EXCEPT ![Head(queue)] = @ - 4] /\ bank' = bank + 4
           /\ discarded' = Append(discarded,Head(queue)) /\ queue' = Tail(queue)
           /\ phase' = IF Len(queue) = 1 THEN "moving-robber" ELSE phase
           /\ UNCHANGED <<victim,locked,revision,request,stolen>>
Move == /\ phase = "moving-robber" /\ phase' \in {"choosing-victim","ready"}
        /\ UNCHANGED <<queue,discarded,hands,bank,victim,locked,revision,request,stolen>>
Choose(v) == /\ phase = "choosing-victim" /\ v \in {1,2}
             /\ victim' = v /\ locked' = v /\ phase' = "theft-pending"
             /\ revision' = revision + 1 /\ request' = revision + 1
             /\ UNCHANGED <<queue,discarded,hands,bank,stolen>>
Fail == /\ phase = "theft-pending" /\ phase' = "theft-failed" /\ revision' = revision + 1
        /\ UNCHANGED <<queue,discarded,hands,bank,victim,locked,request,stolen>>
Retry == /\ phase = "theft-failed" /\ revision < 3
         /\ phase' = "theft-pending" /\ revision' = revision + 1 /\ request' = revision + 1
         /\ UNCHANGED <<queue,discarded,hands,bank,victim,locked,stolen>>
Draw(r) == /\ phase = "theft-pending" /\ r = request
           /\ hands' = [hands EXCEPT ![victim] = @ - 1, ![3] = @ + 1]
           /\ stolen' = stolen + 1 /\ phase' = "ready"
           /\ UNCHANGED <<queue,discarded,bank,victim,locked,revision,request>>
Idle == UNCHANGED vars
Next == Discard \/ Move \/ (\E v \in {1,2}: Choose(v)) \/ Fail \/ Retry \/ (\E r \in 0..3: Draw(r)) \/ Idle
OrderedAndConserved == /\ hands[1] + hands[2] + hands[3] + bank = 16
                       /\ discarded = SubSeq(<<1,2>>,1,Len(discarded))
                       /\ (phase # "discarding" => queue = <<>>)
                       /\ victim = locked /\ stolen <= 1
====
