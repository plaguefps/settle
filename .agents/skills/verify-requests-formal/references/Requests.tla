---- MODULE Requests ----
EXTENDS Integers, Sequences, TLC
\* Two tabs of one browser hold seat A. A frame may still name seat B.
Tabs == 1..2
SeatOf == <<"A", "A">>
Seats == {"A", "B"}
MaxId == 1
MaxEpoch == 2
View(v) == [kind |-> "view", v |-> v, id |-> 0]
Reply(k, i) == [kind |-> k, v |-> 0, id |-> i]
VARIABLES version, actor, toRoom, inbox, held, pending, nextId, epoch, open,
          staleAccepted, foreignAccepted, viewRegressed
vars == <<version, actor, toRoom, inbox, held, pending, nextId, epoch, open,
          staleAccepted, foreignAccepted, viewRegressed>>
ghosts == <<staleAccepted, foreignAccepted, viewRegressed>>
Init == /\ version = 0 /\ actor = "A" /\ toRoom = {}
        /\ inbox = [t \in Tabs |-> <<View(0)>>]
        /\ held = [t \in Tabs |-> -1] /\ pending = [t \in Tabs |-> 0]
        /\ nextId = [t \in Tabs |-> 1] /\ epoch = [t \in Tabs |-> 1]
        /\ open = [t \in Tabs |-> TRUE]
        /\ staleAccepted = FALSE /\ foreignAccepted = FALSE /\ viewRegressed = FALSE
Live(t, ep) == open[t] /\ epoch[t] = ep
\* A tab submits an attempt captured from its held view. A frame may name any seat.
Submit(t, s) == /\ open[t] /\ held[t] >= 0 /\ pending[t] = 0 /\ nextId[t] <= MaxId
                /\ toRoom' = toRoom \cup {[tab |-> t, ep |-> epoch[t], id |-> nextId[t],
                                           seat |-> s, token |-> held[t]]}
                /\ pending' = [pending EXCEPT ![t] = nextId[t]]
                /\ nextId' = [nextId EXCEPT ![t] = @ + 1]
                /\ UNCHANGED <<version, actor, inbox, held, epoch, open, ghosts>>
\* One room event. The input gate keeps it atomic: step, settle, save, then send.
Process(c, next, viewFirst) ==
    /\ c \in toRoom /\ toRoom' = toRoom \ {c}
    /\ IF c.seat = SeatOf[c.tab] /\ c.seat = actor /\ c.token = version
       THEN /\ version' = version + 1 /\ actor' = next
            /\ staleAccepted' = (staleAccepted \/ c.token # version)
            /\ foreignAccepted' = (foreignAccepted \/ c.seat # SeatOf[c.tab])
            /\ inbox' = [t \in Tabs |->
                 IF ~open[t] THEN inbox[t]
                 ELSE IF t = c.tab /\ Live(t, c.ep)
                 THEN inbox[t] \o (IF viewFirst
                                   THEN <<View(version + 1), Reply("accepted", c.id)>>
                                   ELSE <<Reply("accepted", c.id), View(version + 1)>>)
                 ELSE Append(inbox[t], View(version + 1))]
       ELSE /\ inbox' = IF Live(c.tab, c.ep)
                        THEN [inbox EXCEPT ![c.tab] = Append(@, Reply("rejected", c.id))]
                        ELSE inbox
            /\ UNCHANGED <<version, actor, staleAccepted, foreignAccepted>>
    /\ UNCHANGED <<held, pending, nextId, epoch, open, viewRegressed>>
\* A command still on a socket that closed may never reach the room.
Lose(c) == /\ c \in toRoom /\ ~Live(c.tab, c.ep) /\ toRoom' = toRoom \ {c}
           /\ UNCHANGED <<version, actor, inbox, held, pending, nextId, epoch, open, ghosts>>
Receive(t) ==
    /\ open[t] /\ inbox[t] # <<>>
    /\ LET f == Head(inbox[t]) IN
       /\ inbox' = [inbox EXCEPT ![t] = Tail(@)]
       /\ IF f.kind = "view"
          THEN LET adopt == f.v > held[t] IN
               /\ held' = [held EXCEPT ![t] = IF adopt THEN f.v ELSE @]
               /\ viewRegressed' = (viewRegressed \/ (adopt /\ f.v <= held[t]))
               /\ UNCHANGED pending
          ELSE /\ pending' = [pending EXCEPT ![t] = IF f.id = @ THEN 0 ELSE @]
               /\ UNCHANGED <<held, viewRegressed>>
    /\ UNCHANGED <<version, actor, toRoom, nextId, epoch, open, staleAccepted, foreignAccepted>>
\* A dropped socket abandons its pending action; frames for its epoch are ignored.
Drop(t) == /\ open[t] /\ open' = [open EXCEPT ![t] = FALSE]
           /\ pending' = [pending EXCEPT ![t] = 0] /\ inbox' = [inbox EXCEPT ![t] = <<>>]
           /\ UNCHANGED <<version, actor, toRoom, held, nextId, epoch, ghosts>>
\* The upgrade sends the current view before any later event's frames.
Reconnect(t) == /\ ~open[t] /\ epoch[t] < MaxEpoch
                /\ open' = [open EXCEPT ![t] = TRUE] /\ epoch' = [epoch EXCEPT ![t] = @ + 1]
                /\ inbox' = [inbox EXCEPT ![t] = <<View(version)>>]
                /\ UNCHANGED <<version, actor, toRoom, held, pending, nextId, ghosts>>
Idle == UNCHANGED vars
Next == \/ \E t \in Tabs, s \in Seats : Submit(t, s)
        \/ \E c \in toRoom, n \in Seats, f \in BOOLEAN : Process(c, n, f)
        \/ \E c \in toRoom : Lose(c)
        \/ \E t \in Tabs : Receive(t) \/ Drop(t) \/ Reconnect(t)
        \/ Idle
RoomCommands == /\ ~staleAccepted /\ ~foreignAccepted /\ ~viewRegressed
                /\ \A t \in Tabs : held[t] <= version
====
