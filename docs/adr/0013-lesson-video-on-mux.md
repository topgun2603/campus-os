# 13. Lesson video on Mux

Date: 2026-10-19 · Status: accepted · Item: S3-OPS-01 · Decided by: the owner

Drafted as ADR-0012; renumbered 0013 when S3-API-19 took 0012 for the GST
particulars first. Migration 0045, which is immutable, still names it
`0012-lesson-video-on-mux.md` in a comment.

## Context

The Smart LMS plays lesson video. Until now a lesson was a file in our own
store, served through a signed URL by the API (`S3-API-03`, `S3-API-05`).
That works, but it is the wrong shape for video at any scale: every byte goes
through our process, there is one bitrate for every phone on every network,
and nothing turns the audio into a transcript.

The registry left the vendor open, and named two: Mux or Cloudflare Stream.
The owner answered on 19 October: **Mux**.

The lesson player needs four things from the service, and they are why the
choice was about more than price:

- **Captions and a transcript.** The player's "Search inside this lesson" and
  the transcript search in `S3-WEB-04` need the words that were said.
- **Viewer analytics.** "See my child's activity" needs to know what was
  watched, and for how long.
- **Signed playback.** A Premium lesson is paid for. A URL that plays it
  forever for whoever it is forwarded to is a lesson given away.
- **Uploads that bypass us.** A lesson is hundreds of megabytes; the browser
  should send it straight to the video service.

## Decision

**Mux Video**, through the official `@mux/mux-node` SDK, behind a
`VideoProvider` class in `services/api/src/video/`. Nothing outside that
directory names Mux.

- **Cheaper at pilot scale.** 100,000 free delivery minutes a month, then
  storage at $3 and delivery at $1 per 1,000 minutes. A pilot school's
  viewing fits inside the free tier.
- **Auto-generated captions and transcripts are included.** They feed the
  transcript search (`S3-WEB-04`) and the library search.
- **Mux Data viewer analytics are included.** They feed "see my child's
  activity".
- **Signed playback is included.** Every asset is created with a *signed*
  playback policy only - there is no public playback id to leak - and the API
  mints a short-lived RS256 token per viewer, after the same tenant, campus and
  entitlement checks the file route makes.
- **One vendor to maintain** for upload, encoding, delivery, captions and
  analytics.

How it fits together:

1. A teacher asks `POST /v1/learning/content/{id}/video-upload` for a Mux
   *direct upload*. The browser PUTs the file to the URL it gets back; the bytes
   never pass through the API.
2. Mux reports progress by webhook to `POST /v1/public/video/mux/webhook`. The
   signature is verified over the exact bytes, stale or unsigned deliveries are
   refused, and each event id is recorded in the transaction that applies it,
   so a retry is a no-op.
3. The tenant is resolved from the upload and asset ids **we stored**, through a
   SECURITY DEFINER lookup (`app_resolve_video`, migration 0045) - the same
   pattern as the Razorpay webhook. Nothing in the payload is trusted to name a
   school.
4. Each state change - processing, ready, failed, transcript stored - writes
   `audit_event` in its transaction.
5. `GET /v1/learning/content/{id}/playback` returns a Mux signed token for a
   Mux-hosted lesson, and our own signed URL for a file, as before.

## Consequences

- **No Hindi captions.** Mux's generated captions cover English and about
  twenty European languages; Hindi is not among them, and its `auto` detection
  can only choose from that list. A Hindi lesson is uploaded with no caption
  request rather than transcribed as the wrong language. Hindi transcripts are
  either typed in (`PUT .../transcript`) or come from a second recogniser,
  which would be its own item.
- **The transcript is stored as text, not cues.** Mux's transcript carries no
  per-line confidence, and 0034 requires one of every machine-made cue. The
  text is stored with its own search vector and searched by the library. Turning
  Mux's WebVTT into seekable cues needs a decision about what a vendor cue's
  confidence is, and is not done here.
- **Unconfigured is a 503, for video alone.** Without the five `MUX_*`
  variables the video endpoints say "video is not configured" and the rest of
  the API - including lessons stored as files - works as before. Terraform
  creates the secret empty in both environments; the owner fills it in.
- **Revocation is the token's lifetime.** As with our own grant, a token is
  checked when it is minted, not when it is used. It lives as long as
  `LMS_PLAYBACK_TTL_SECONDS` (ten minutes by default).
- **Switching provider is one adapter.** A second implementation of
  `VideoProvider`, one line in `VideoModule`, and a value added to the
  `provider` CHECK on `content_video`.

### Children on video are personal data

Video of children is personal data under the DPDP Act, and **Mux does not
guarantee that it is stored in India.** A teacher's lesson with only the
teacher on camera is not the concern. A classroom recording that shows
children is: it needs parental consent under whatever `DEC-06` decides, or it
stays off the video service. Until `DEC-06` is answered, classroom recordings
of children should not be uploaded to Mux, and nothing in this item makes that
choice automatically - it is a policy for schools, not a property of the code.

## Rejected

**Cloudflare Stream.** Comparable features, and a reasonable choice. Rejected
on cost and on how it fails: storage is $5 per 1,000 minutes, bought in advance
rather than billed as used, there is no free delivery tier, and when the
prepaid storage runs out uploads stop. For a pilot with uncertain volume that
is the wrong failure - a teacher's upload refused because of a billing
threshold nobody was watching.

**Keeping video in our own store.** It works today and stays as the fallback.
But it has no adaptive bitrate, no captions and no analytics, and every byte of
every lesson passes through the API process.
