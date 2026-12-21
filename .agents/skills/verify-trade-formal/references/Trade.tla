---- MODULE Trade ----
EXTENDS Naturals, TLC
VARIABLES phase, offerTerms, openedRevision, responses, hands, revision, replaces, confirmedBy, paid, paidPartner, paidTerms
vars == <<phase, offerTerms, openedRevision, responses, hands, revision, replaces, confirmedBy, paid, paidPartner, paidTerms>>

OfferTerms == {1, 2}
Answers == {"accepted", "declined", "counter1", "counter2"}
Respondents == {2, 3}
MaxRev == 5

AgreedTerm(s) ==
    CASE responses[s] = "accepted" -> offerTerms
      [] responses[s] = "counter1" -> 1
      [] responses[s] = "counter2" -> 2
      [] OTHER -> 0

Init == /\ phase = "ready"
        /\ offerTerms = 1
        /\ openedRevision = 0
        /\ responses = [s \in Respondents |-> "pending"]
        /\ hands = <<2, 2, 2>>
        /\ revision = 0
        /\ replaces = 0
        /\ confirmedBy = 0
        /\ paid = FALSE
        /\ paidPartner = 0
        /\ paidTerms = 0

Propose(a, r, t) ==
    /\ a = 1
    /\ t \in OfferTerms
    /\ revision < MaxRev
    /\ hands[1] >= t
    /\ (   (phase = "ready" /\ r = revision)
        \/ (phase = "offered" /\ r = openedRevision /\ replaces < 1))
    /\ phase' = "offered"
    /\ offerTerms' = t
    /\ openedRevision' = revision + 1
    /\ responses' = [s \in Respondents |-> "pending"]
    /\ revision' = revision + 1
    /\ replaces' = IF phase = "offered" THEN replaces + 1 ELSE replaces
    /\ UNCHANGED <<hands, confirmedBy, paid, paidPartner, paidTerms>>

Respond(s, r, ans) ==
    /\ phase = "offered"
    /\ s \in Respondents
    /\ ans \in Answers
    /\ revision < MaxRev
    /\ r = openedRevision
    /\ LET nextResp == [responses EXCEPT ![s] = ans]
       IN /\ responses' = nextResp
          /\ phase' = IF \A k \in Respondents : nextResp[k] = "declined" THEN "closed" ELSE "offered"
    /\ revision' = revision + 1
    /\ UNCHANGED <<offerTerms, openedRevision, hands, replaces, confirmedBy, paid, paidPartner, paidTerms>>

Confirm(a, r, p, t) ==
    /\ phase = "offered"
    /\ a = 1
    /\ r = openedRevision
    /\ p \in Respondents
    /\ responses[p] \in {"accepted", "counter1", "counter2"}
    /\ t = AgreedTerm(p)
    /\ hands[1] >= t
    /\ hands' = [hands EXCEPT ![1] = @ - t, ![p] = @ + t]
    /\ confirmedBy' = a
    /\ paid' = TRUE
    /\ paidPartner' = p
    /\ paidTerms' = t
    /\ phase' = "confirmed"
    /\ revision' = revision + 1
    /\ UNCHANGED <<offerTerms, openedRevision, responses, replaces>>

Close(a, r) ==
    /\ phase = "offered"
    /\ a = 1
    /\ r = openedRevision
    /\ phase' = "closed"
    /\ revision' = revision + 1
    /\ UNCHANGED <<offerTerms, openedRevision, responses, hands, replaces, confirmedBy, paid, paidPartner, paidTerms>>

Idle == UNCHANGED vars

Next == (\E a \in 1..3, r \in 0..MaxRev, t \in OfferTerms : Propose(a, r, t))
        \/ (\E s \in Respondents, r \in 0..MaxRev, ans \in Answers : Respond(s, r, ans))
        \/ (\E a \in 1..3, r \in 0..MaxRev, p \in Respondents, t \in OfferTerms : Confirm(a, r, p, t))
        \/ (\E a \in 1..3, r \in 0..MaxRev : Close(a, r))
        \/ Idle

ConservedAndAuthorized ==
    /\ hands[1] + hands[2] + hands[3] = 6
    /\ (phase = "offered" => ~(\A k \in Respondents : responses[k] = "declined"))
    /\ (phase = "offered" => openedRevision <= revision)
    /\ (paid => /\ confirmedBy = 1
                /\ paidPartner \in Respondents
                /\ paidTerms = AgreedTerm(paidPartner)
                /\ hands[1] = 2 - paidTerms
                /\ hands[paidPartner] = 2 + paidTerms
                /\ \A k \in Respondents : k # paidPartner => hands[k] = 2)
    /\ (~paid => hands = <<2, 2, 2>>)
====
