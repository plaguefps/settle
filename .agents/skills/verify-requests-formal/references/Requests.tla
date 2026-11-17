---- MODULE Requests ----
EXTENDS Integers, Sequences, TLC
\* One tab holds seat "own". Every other seat or tab appears only as room events it causes.
Seats == {"own", "other"}
MaxId == 2
MaxEpoch == 2
MaxVersion == 1
View(v) == [kind |-> "view", v |-> v, id |-> 0]
Reply(k, i) == [kind |-> k, v |-> 0, id |-> i]
VARIABLES version, actor, toRoom, inbox, held, pending, nextId, epoch, open,
          staleAccepted, foreignAccepted, viewRegressed
vars == <<version, actor, toRoom, inbox, held, pending, nextId, epoch, open,
          staleAccepted, foreignAccepted, viewRegressed>>
ghosts == <<staleAccepted, foreignAccepted, viewRegressed>>
\* The tab starts holding the first view; the upgrade snapshot path is `Reconnect`.
Init == /\ version = 0 /\ actor = "own" /\ toRoom = {} /\ inbox = <<>>
        /\ held = 0 /\ pending = 0 /\ nextId = 1 /\ epoch = 1 /\ open = TRUE
        /\ staleAccepted = FALSE /\ foreignAccepted = FALSE /\ viewRegressed = FALSE
\* The tab submits an attempt captured from its held view. A frame may name any seat.
Submit(s) == /\ open /\ pending = 0 /\ nextId <= MaxId
             /\ toRoom' = toRoom \cup {[ep |-> epoch, id |-> nextId, seat |-> s, token |-> held]}
             /\ pending' = nextId /\ nextId' = nextId + 1
             /\ UNCHANGED <<version, actor, inbox, held, epoch, open, ghosts>>
\* One room event. The input gate keeps it atomic: step, settle, save, then send.
Process(c) ==
    /\ c \in toRoom /\ toRoom' = toRoom \ {c}
    /\ IF c.seat = "own" /\ c.seat = actor /\ c.token = version
       THEN /\ version' = version + 1
            /\ staleAccepted' = (staleAccepted \/ c.token # version)
            /\ foreignAccepted' = (foreignAccepted \/ c.seat # "own")
            /\ inbox' = IF ~open THEN inbox
                        ELSE IF epoch = c.ep
                        THEN inbox \o <<View(version + 1), Reply("accepted", c.id)>>
                        ELSE Append(inbox, View(version + 1))
       ELSE /\ inbox' = IF open /\ epoch = c.ep THEN Append(inbox, Reply("rejected", c.id))
                        ELSE inbox
            /\ UNCHANGED <<version, staleAccepted, foreignAccepted>>
    /\ UNCHANGED <<actor, held, pending, nextId, epoch, open, viewRegressed>>
\* Another seat acts and hands it the next decision; the room pushes the new view.
Elsewhere == /\ version < MaxVersion /\ version' = version + 1 /\ actor' = "other"
             /\ inbox' = IF open THEN Append(inbox, View(version + 1)) ELSE inbox
             /\ UNCHANGED <<toRoom, held, pending, nextId, epoch, open, ghosts>>
\* A command still on a socket that closed may never reach the room.
Lose(c) == /\ c \in toRoom /\ ~(open /\ epoch = c.ep) /\ toRoom' = toRoom \ {c}
           /\ UNCHANGED <<version, actor, inbox, held, pending, nextId, epoch, open, ghosts>>
Receive == /\ open /\ inbox # <<>>
           /\ LET f == Head(inbox) IN
              /\ inbox' = Tail(inbox)
              /\ IF f.kind = "view"
                 THEN LET adopt == f.v > held IN
                      /\ held' = IF adopt THEN f.v ELSE held
                      /\ viewRegressed' = (viewRegressed \/ (adopt /\ f.v <= held))
                      /\ UNCHANGED pending
                 ELSE /\ pending' = IF f.id = pending THEN 0 ELSE pending
                      /\ UNCHANGED <<held, viewRegressed>>
           /\ UNCHANGED <<version, actor, toRoom, nextId, epoch, open, staleAccepted, foreignAccepted>>
\* A dropped socket abandons the pending action; frames for its epoch are ignored.
Drop == /\ open /\ open' = FALSE /\ pending' = 0 /\ inbox' = <<>>
        /\ UNCHANGED <<version, actor, toRoom, held, nextId, epoch, ghosts>>
\* The upgrade sends the current view before any later event's frames.
Reconnect == /\ ~open /\ epoch < MaxEpoch /\ open' = TRUE /\ epoch' = epoch + 1
             /\ inbox' = <<View(version)>>
             /\ UNCHANGED <<version, actor, toRoom, held, pending, nextId, ghosts>>
Idle == UNCHANGED vars
\* Named wrappers, so TLC reports these steps by name rather than as `Next`.
Act == \E s \in Seats : Submit(s)
RoomEvent == \E c \in toRoom : Process(c)
CommandLost == \E c \in toRoom : Lose(c)
Next == Act \/ RoomEvent \/ Elsewhere \/ CommandLost \/ Receive \/ Drop \/ Reconnect \/ Idle
RoomCommands == /\ ~staleAccepted /\ ~foreignAccepted /\ ~viewRegressed /\ held <= version
====
