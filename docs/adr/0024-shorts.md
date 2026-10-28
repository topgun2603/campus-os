# ADR-0024: Shorts - free vertical clips for discovery, and vertical lessons in courses

- Status: accepted
- Date: 2026-10-28
- Deciders: the owner
- Extends: ADR-0020 (the learning marketplace)

## Context

The owner asked for "shorts" like YouTube Shorts: short, vertical videos that teachers make. Learners on phones swipe through vertical video, and a teacher's 30-second explanation is the cheapest way to show how they teach before anyone pays.

The owner settled three questions on 2026-10-28:

1. **What shorts are for: both.**
   - A free discovery feed of vertical clips.
   - Courses may also contain vertical lessons.
2. **Where: the phone app and the website.**
   - A Shorts tab in the Learn app and a Shorts page on the site.
   - Teachers upload from the website studio.
3. **Review: every short is reviewed before it is seen,** as courses are. Children watch this feed.

## Decision

### A short

- A short is a **vertical** video of **at most two minutes** (raised from 60 seconds; see the amendment below). A creator uploads it from the studio, with a caption and optionally one of their own courses to point to.
- Videos go through the same provider as lessons (Mux, direct upload from the browser). The provider's ready event reports duration and aspect ratio. A clip that is landscape or square, or longer than two minutes, is refused at that point with a reason the creator can act on. It is never shown.
- A short lives in the creator's tenant. When the creator submits it, the API writes a public copy into the open learning tenant (`market_short`), exactly as a course is copied into `network_catalogue_entry`. The feed reads only the copy.

### Review and safety

- A submitted short is `pending` until a platform operator approves or rejects it, with a reason.
- Only `listed` shorts appear in the feed.
- Learners can report a short. Reports join the flagged-content queue (S4-API-19), and a short can be delisted like a course.
- A suspended creator's shorts leave the feed with their courses.

### Playback

- Shorts are free, but their playback is still signed and short-lived, issued by a public API route per short.
- The provider's asset is never public, so a delisted short stops playing at once.

### Vertical lessons

- A course lesson may be vertical. The lesson records its aspect ratio from the same ready event, and the player frames it.
- No separate kind of course is created: a course is simply made of lessons, some of which are vertical.

## Rejected options

- **Shorts live instantly, removed on report.** Rejected by the owner. A feed that children watch is reviewed first, as courses are.
- **Shorts as a paid product of their own.** Rejected: a short exists to sell a course, and paying per clip would kill the discovery it is for.
- **Re-encoding landscape clips into vertical (cropping) automatically.** Rejected: it cuts off a teacher's board or face without asking. The creator is told to upload vertical instead.
- **A public provider playback policy for shorts.** Rejected: delisting must stop playback immediately, which a public URL cannot do.

## Consequences

- There are two review queues for operators (courses and shorts). They share the console's review screen pattern.
- The feed is newest-first for now. Ranking (views, completion, follow) is later work, and needs view counts that the feed will start recording.

## Amendment, 2026-10-28: two minutes, not 60 seconds

The owner raised the limit to **two minutes**: a worked example done properly takes longer than a minute, and the point of a short is to show how a teacher teaches. S4-API-28 changes the API's limit and the database check (migration 0195). Everything else in this record stands.

Rejected: keeping 60 seconds to match other platforms' shorts. Our shorts sell courses, not attention, and a minute was cutting explanations short.
