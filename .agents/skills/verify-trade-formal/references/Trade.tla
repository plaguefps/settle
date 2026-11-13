---- MODULE Trade ----
EXTENDS Naturals, TLC
VARIABLES phase, from, to, hands, revision, acceptedBy, paid
vars == <<phase, from, to, hands, revision, acceptedBy, paid>>
Init == /\ phase = "ready" /\ from = 1 /\ to = 2 /\ hands = <<2,2,2>>
        /\ revision = 0 /\ acceptedBy = 0 /\ paid = FALSE
Propose(a,b) == /\ phase = "ready" /\ revision = 0
               /\ a # b /\ 1 \in {a,b}
               /\ phase' = "offered" /\ from' = a /\ to' = b /\ revision' = 1
               /\ UNCHANGED <<hands,acceptedBy,paid>>
Counter(a) == /\ phase = "offered" /\ revision < 3 /\ a = to
              /\ from' = to /\ to' = from /\ revision' = revision + 1
              /\ UNCHANGED <<phase,hands,acceptedBy,paid>>
Accept(a,r) == /\ phase = "offered" /\ a = to /\ r = revision
               /\ hands[from] >= 1
               /\ hands' = [hands EXCEPT ![from] = @ - 1, ![to] = @ + 1]
               /\ acceptedBy' = a /\ paid' = TRUE /\ phase' = "accepted"
               /\ revision' = revision + 1 /\ UNCHANGED <<from,to>>
Close(a) == /\ phase = "offered" /\ a \in {from,to}
            /\ phase' = "closed" /\ revision' = revision + 1
            /\ UNCHANGED <<from,to,hands,acceptedBy,paid>>
Idle == UNCHANGED vars
Next == (\E a,b \in 1..3: Propose(a,b)) \/ (\E a \in 1..3: Counter(a) \/ Close(a))
        \/ (\E a \in 1..3,r \in 0..3: Accept(a,r)) \/ Idle
ConservedAndAuthorized == /\ hands[1]+hands[2]+hands[3] = 6
                         /\ (paid => acceptedBy = to)
                         /\ (~paid => hands = <<2,2,2>>)
====
