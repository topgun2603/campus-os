# 8. SMS through AWS, and the DLT paperwork that is not code

Date: 2026-09-18 · Status: accepted · Item: S2-OPS-03

## Context

Fee reminders, attendance alerts and admission acknowledgements reach Indian
parents by SMS before they reach them any other way. `S2-OPS-03` builds that,
and it was the one slice 2 item waiting on a vendor nobody had named.

The owner answered on 18 September: **AWS**.

What makes this more than picking an API is TRAI's DLT regime. Every
commercial SMS to an Indian number must be sent from a registered header by a
registered entity, against a template registered in advance. An unregistered
message is not slow — it is dropped by the operator. So the vendor decision is
mostly a decision about whose DLT workflow we live inside.

## Decision

**AWS End User Messaging SMS** — the service formerly called Amazon Pinpoint
SMS. In `ap-south-1`, alongside everything else.

**Not Amazon SNS.** SNS can put an SMS on a wire, but the India DLT
attributes — entity id, template id, registered sender id — belong to the End
User Messaging surface. Reaching for SNS because it is the familiar one is how
this ends up sending messages that operators drop.

*A caveat worth writing down rather than discovering: AWS renamed this service,
and the console naming should be confirmed against current documentation before
`S2-OPS-03` starts. The decision is "AWS", and the exact service name is a fact
to check, not one to take from this file.*

## Consequences

- **Registration is paperwork, and it blocks sending, not building.** Somebody
  has to register the entity with a DLT operator, register the header (the
  six-character sender id a parent sees), register each template, and then
  bring those ids into AWS. No code shortens that, and it takes days rather
  than minutes. `S2-OPS-03` can build the template registry and the sender
  against a fake; it cannot deliver a message until this is done.
- **Templates are content, so they are rows.** A DLT template is approved text
  with numbered variables, and the approved text is what must be sent —
  character for character. That makes it a table with the DLT template id
  beside it, not a string in TypeScript, and eventually a screen where a school
  can see which of their messages are approved.
- **Every send carries the entity id and the template id.** A message assembled
  without them is dropped downstream with no useful error, which is the failure
  mode this codebase should assume and test for.
- **There is a sandbox before there is production.** AWS holds new accounts to
  a small set of verified destinations until production access is granted, so
  the first real send is later than the first working send.
- **One vendor, one bill, one IAM.** The API already runs on ECS in
  `ap-south-1` with Secrets Manager and an OIDC role; adding SMS adds a
  permission rather than an account, a contract and a second set of
  credentials.
- **Nothing about this is in the repository.** No keys, no entity id in a
  config file. They are injected the way `DATABASE_URL` is.

## Rejected

**MSG91, Gupshup, Kaleyra.** India-native, and genuinely better at the DLT
part — they will often walk an entity through registration, and their template
tooling is built for this regime rather than adapted to it. Rejected because
each is a second vendor with a second account, a second bill and a second set
of credentials, in a product with one developer. If DLT registration through
AWS turns out to be painful enough to cost days, this is the decision to
reopen, and that is a real possibility rather than a polite hedge.

**Twilio.** The same objection, at a higher price, with no advantage here.

**Amazon SNS.** Already covered above: the wrong door for India.

**WhatsApp instead of SMS.** Higher engagement and parents prefer it, but it is
opt-in, template-approved by Meta, and does not reach a parent whose number was
written on an admission form three years ago. SMS is the channel that reaches
everybody; WhatsApp is a later addition beside it, not a replacement for it.
