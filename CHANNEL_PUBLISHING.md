# Telegram channel publishing

## Action-labelled copy buttons, owner 23 October 2026

Use `copyButtons:[{label,text}]` for 1–3 reviewed phrases with short, specific
Russian action labels (40 UTF-16 units maximum). Each button copies only its
explicit text (1–256 UTF-16 units), present in the post with a visible translation.
One button per row; retain all existing site/source/referral buttons after them.
Do not guess phrases, promise a button sends a message, or add a callback handler.
For identical text repeated in a quiz, an explicit unique `source` excerpt may
identify the intended occurrence. It must appear once in the original post and
contain the copied phrase once. Spoiler entities/answer text stay unchanged.
Legacy `copyText` still works; with copyButtons it must match a selected phrase,
so it cannot silently disappear. No second generic duplicate copy button.

Future phrase posts use labels such as “Попросить счёт”, “Попросить соус отдельно”
and “Сообщить место встречи”. Current scope adds nine buttons across seven source
entries, including two already-published entries that are NOT edited by this
source change. Preserve body/dedup identity, IDs, times, hashtags and signature.
No extra posts, public tests, historical rewrites or AI requests are authorized
by this presentation update. See docs/COPY_ACTIONS_2026-10-23.md and the separate
network handoff docs/COPY_BUTTON_HANDOFF.md.

## Topic hashtags, owner 23 October 2026

Every queued post needs 1–3 reviewed `topics` from channel-topics.mjs (normally
2–3). Add metadata when replenishing; the queue rejects unmapped new entries.
Use #Фразы with #Приветствия, #Ресторан or #Такси as appropriate; meal-specific
tags are reserved for meal-specific material. No automatic keyword guessing.
channelText appends the hashtags outside the original body/signature and the
presentation supplies UTF-16 hashtag entities. Preserve content dedup, IDs,
copy/source buttons and full caption limits. See docs/CHANNEL_TOPICS_2026-10-23.md.
Already-delivered posts require separate observed edits; queue metadata does not
edit history. Never overwrite an owner's manual changes from old source text.

## Brand signature, owner 23 October 2026

From the 23 October 09:00 slot onward, future entries inherit `brandCTA` metadata
(`rate`, `share`, or `warn`; safe default `share`) from channel-posts.mjs. Choose
it explicitly for new editorial entries: real place/visit discussions may use
`rate`; checked scam/report topics may use `warn`; discoveries and fictional
comics normally use `share`. Do not append a second manual signature.

`channelText(post)` appends the contextual CTA and approved RU motto from
brand-copy.mjs. The publisher sends this composed text/caption, checks its final
UTF-16 length, and keeps the original `post.text`/photo hash and stable ID for
deduplication. This presentation change never resends delivered content or edits
old messages. Entities/copy/link buttons keep their original spans and URLs;
the signature remains outside hidden answers. Long final captions fail validation
instead of truncating useful content or links. See docs/BRAND_VOICE.md for captions.

The schedule, enablement, bot credentials, receipts and paused video publishing
are unchanged. Mocked sends prove payload construction, not a real Telegram send.

## Owner standard transferred on 22 October 2026

Read `docs/TELEGRAM_STANDARD.md` before editing queue content, illustrations or
delivery. This adapts the owner's Telegram network handoff to this channel;
tokens, identities, schedules and budgets of the other channels are not copied.
Keep the existing stable post/content dedup records. Optional reviewed
`copyText`, `buttons` and `formatting` fields affect presentation only, not the
legacy content hash. `channel-presentation.mjs` validates them before sending.
The two copy phrases for 27 October and the three site buttons preserve their
original post IDs, text, dates and exact URLs. Already-sent slots do not resend.

Native MessageEntity offsets use UTF-16 and leave the original text intact;
HTML-looking input is literal, not executable Telegram markup. Supported optional
formatting: bold, spoiler, expandable_blockquote, each naming one unique exact
substring. No nesting or automatic hiding of sources/footers. Copy buttons copy
one explicit phrase of at most 256 UTF-16 units actually present once in the post.
URL buttons merge with copy buttons; callback buttons and external URL guessing
are not supported. The feature is tested offline, not claimed as client-verified
until an actual approved scheduled post and receipt can be observed.

New successful sends require a positive message_id and the exact channel chat_id
in Telegram's response. Receipts retain planned time, observed delivery time and
delay in minutes. Old receipts are retained as-is and explicitly labelled when
chat_id was not recorded. `/channel` is read-only and shows current rights,
numeric channel ID, enablement, recent receipts and review count only to the
authenticated owner. It does not post publicly or enable the queue.

Run `node scripts/audit-channel-queue.mjs` for an offline seven-day slot/media
report in `quality-reports/channel-readiness.json`. Exit 1 means known editorial
gaps; it does not mean the live website is down. The report never sends anything
or invents delivery. Exact-file hashes catch identical assets across history;
they cannot certify that crops/recolours use a different original scene.

Offline audit refreshed 22 October 2026 at 10:03 Bangkok: the comic-only
change adds episode 010 «Морская почта» for 28 October, 20:30, with expiry 23:30.
The reviewed source queue now contains seven separate comic pages for 22–28
October; files exist and no exact-file duplicates or slot collisions were found.
Provenance, SHA-256 and visual review: `docs/OKI_COMIC_BUFFER_20261022.md`.
The integrated text-style update also fills ordinary 28 October slots at 09:00,
14:00 and 19:30: no future scheduled slots are missing through 28 October.
The overall audit remains `ready:false`: 19 future ordinary entries still lack
separate illustrations at the 22 October afternoon checkpoint. These are editorial
gaps, not a website outage. Source coverage alone does not confirm deployment,
runtime enablement, numeric channel identity or delivery. Release evidence is
recorded in the task note; only authenticated runtime receipts prove delivery.

Offline text-queue checkpoint 26 October 2026: reviewed ordinary posts and
separate illustrations cover every remaining ordinary slot from 26 October
14:00 through 1 November 19:30. The 09:00 slot was inside the 30-minute guard
and was not changed or backfilled. Audit found no ordinary slot/image gap,
collision or exact image duplicate. The combined audit remains `ready:false`
only for the separate 20:30 Oki slots on 29 October–1 November. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_TEXT_BUFFER_20261026.md`; queue state still does not prove delivery.

Offline text-queue checkpoint 27 October 2026: three reviewed ordinary entries
and three distinct illustrations extend all 09:00, 14:00 and 19:30 slots through
2 November. Provenance and SHA-256 are in
`docs/CHANNEL_TEXT_BUFFER_20261027.md`. The combined audit may still report the
separate missing 20:30 Oki slots; that is not an ordinary-text gap or delivery
receipt.

Offline text-queue checkpoint 28 October 2026: three reviewed ordinary entries
and three distinct illustrations extend all 09:00, 14:00 and 19:30 slots through
3 November. Provenance and SHA-256 are in
`docs/CHANNEL_TEXT_BUFFER_20261028.md`. The combined audit may still report the
separate missing 20:30 Oki slots; that is not an ordinary-text gap or delivery
receipt.

## Rolling text queue (owner 19 October 2026)

Maintain seven future calendar days of reviewed text posts. The existing daily
editorial automation is enabled without a COUNT/UNTIL end date and runs in the
Bangkok morning; it replenishes the queue through a checked GitHub PR. It is
Telegram-only and does not resume paused TikTok/YouTube publishing. Text slots
are 09:00, 14:00 and 19:30 Asia/Bangkok every day. The additional daily Oki
comic has its separate 20:30 slot and never replaces these text posts.
Never backfill missed slots in a burst. Keep existing IDs and delivery history;
warn the owner if replenishment fails or the confirmed buffer drops below 48h.
New text content is reviewed by the editorial task under the owner's ongoing
authorization; public test messages and automatic ambiguous-send retries remain
prohibited. A schedule/commit is not evidence that Telegram delivered a post.

Owner-authorized channel: @PattayaOk_Ok. Bot identity must be @Aibotadam_bot.
Uses the existing TG_BOT_TOKEN and owner TG_CHAT_ID only inside Cloudflare.
Never change TG_CHAT_ID to the channel: that would redirect payment notifications.

The separate ChannelPublisher namespace stores enablement and delivery records;
ADS_STORE and payment notifications are not modified. A cron checks every 15
minutes. The queue starts disabled. Only the existing authenticated owner may
enable it using /channel_start, inspect permissions using /channel, or stop it
using /channel_stop in Adam's private chat. Stop cannot undo a send already begun.

channel-posts.mjs contains reviewed posts, explicit publishAt/expiresAt times and
approval flags. The Worker only delivers reviewed entries; ongoing editorial
replenishment is provided by the separate daily task above. The initial intro is
eligible from 19:00 Bangkok on 15 October until 19:00 on 16 October 2026; it will
not publish unless the owner enables the queue. Every queued post needs a stable
ID. Both ID and text hash are reserved durably before sending to prevent duplicates
across overlapping cron calls, restarts and deployments. Never erase these records
to retry a send: Telegram delivery may have succeeded before a timeout. Failures
become needs_review and trigger a private owner notification when possible.

No test message is sent publicly. Tests mock all Telegram API calls. A live
permission check still requires the owner command after the verified release.
New videos require owner approval; the four videos supplied on 15 October are
already published on TikTok and must not be automatically reposted.

## Reviewed comics (owner 19 October 2026; reaffirmed 20 October)

Publish one additional new Oki comic every day at 20:30 Asia/Bangkok, with Russian
dialogue, varied panel sizes and Oki's exact approved reference. This supersedes
the former Tuesday/Friday schedule. Preserve an already approved/sent comic for
the same day; never add a second or resend an old slot under a new ID. If 20:30
is occupied, preserve that post and use the nearest later free slot at least
30 minutes after it. New daily IDs are stable and unique; expiresAt is three
hours after publishAt. Ordinary 09:00, 14:00 and 19:30 text slots remain.
Until 1 November 2026 publish only to Telegram; do not resume TikTok, YouTube or
Metricool. No repeated routine owner approval is required for this comic task.
Owner decision 20 October 2026: keep at least seven upcoming calendar days of
finished, individually reviewed comic pages ready in the queue. The combined morning “Пополнять OK-OK: посты и Оки” task replenishes missing future 20:30 slots (owner28 October);
preserve existing episodes and delivery records. Warn if confirmed ready
coverage falls below 48 hours. Scripts or unmerged PRs are not ready coverage.
The seven-page buffer adds about 4.1 MB of JPEG assets to the former 27.8 MB
bundle. The total static budget is 33 MB for this owner-requested expansion;
HTML, gzip and JavaScript budgets remain unchanged. Comics are fetched only
for channel delivery, never loaded by the website UI or added to its precache.
Expired later episodes remain in Git but are excluded from the public build.
Each page must be reviewed before entering the queue. The first episode replaces the
16 October 19:30 text slot, retaining its ID so an already-delivered slot cannot
be sent again. Optional `photo` uses only versioned images at
https://www.ok-ok.click/assets/channel/. Captions must fit 1024 characters.
Assets are copied from channel-media during the native build; max 10 MB.
Photo posts read the reviewed file through the internal ASSETS binding and upload
its bytes using multipart sendPhoto. Telegram never fetches the public URL.
Text posts retain sendMessage and their existing
text hashes. Ambiguous photo sends are never retried automatically or replaced
with text. New comics require reviewed content; do not invent real visits,
prices or documentary depictions. The approved published comic is the public Oki style reference.

## Buffer checkpoint — 30 October 2026

Thirteen new reviewed entries: seven distinct Oki pages #011–017 for30 October–5 November20:30 and six ordinary posts for4–5 November. Visa checklist is4 November09:00 with exact enquiry-copy button. Existing slots/media remain unchanged. Source/provenance and delivery hashes: docs/CHANNEL_BUFFER_20261030.md. Offline audit ready:true with no future gaps/collisions/missing/duplicate files. Deployment and actual Telegram delivery require separate evidence. Text and comic replenishment now share one morning automation; the separate comic task is paused. No automation changes are made by this source update.

## Buffer checkpoint — 5 November 2026

Twenty-eight reviewed entries fill 6–12 November: 21 ordinary posts at 09:00,
14:00 and 19:30 plus seven distinct Oki pages #18–24 at 20:30. Existing 5 November
slots remain unchanged. Provenance, SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261105.md`. Offline audit is `ready:true` with no missing
slot/image, collision or exact duplicate. This checkpoint does not prove
deployment, runtime enablement or Telegram delivery. No automation is changed.

## Buffer checkpoint — 16 November 2026

The lightweight joint check found only four complete future days, 16–19
November. Twelve reviewed entries fill only the missing 20–22 November slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#32–34 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261116.md`. Offline audit is `ready:true` with no missing
slot/image, collision or exact duplicate through 22 November. This checkpoint
does not prove deployment, runtime enablement or Telegram delivery. No
automation or schedule is changed.

## Buffer checkpoint — 19 November 2026

The lightweight joint check found only four complete future days, 19–22
November. Twelve reviewed entries fill only the missing 23–25 November slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#35–37 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261119.md`. The offline audit must show no missing
slot/image, collision or exact duplicate through 25 November before release.
This checkpoint does not prove deployment, runtime enablement or Telegram
delivery. No automation or schedule is changed.

## Buffer checkpoint — 21 November 2026

The lightweight joint check found only four complete future days, 22–25
November. Twelve reviewed entries fill only the missing 26–28 November slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#38–40 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261121.md`. The offline audit must show no missing
slot/image, collision or exact duplicate through 28 November before release.
This checkpoint does not prove deployment, runtime enablement or Telegram
delivery. No automation, website layout or schedule is changed.

## Buffer checkpoint — 24 November 2026

The lightweight joint check found only two complete active days, 24–25
November. The existing PR preserves its reviewed 26–28 November entries, and
eight new reviewed entries fill only the remaining 29–30 November slots: six
ordinary posts at 09:00, 14:00 and 19:30 plus two distinct Oki pages #41–42 at
20:30. Existing entries and media remain unchanged. Provenance, source/final
SHA-256 and visual review are in `docs/CHANNEL_BUFFER_20261124.md`. The offline
audit must show no missing slot/image, collision or exact duplicate through
30 November before release. This checkpoint does not prove deployment, runtime
enablement or Telegram delivery. No automation, website layout, advertising
state or schedule is changed.

## Buffer checkpoint — 27 November 2026

The lightweight joint check found only four complete future days, 27–30
November. Twelve reviewed entries fill only the missing 1–3 December slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#43–45 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261127.md`. The offline audit must show no missing
slot/image, collision or exact duplicate through 3 December before release.
This checkpoint does not prove deployment, runtime enablement or Telegram
delivery. No automation, website layout, advertising state or schedule is
changed.

## Buffer checkpoint — 30 November 2026

The lightweight joint check found only four complete future days, 30 November–3
December. Twelve reviewed entries fill only the missing 4–6 December slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#46–48 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261130.md`. The offline audit reports `ready:true` with
no missing slot/image, collision or exact duplicate through 6 December. This
checkpoint does not prove deployment, runtime enablement or Telegram delivery.
No automation, website layout, advertising state or schedule is changed.

## Buffer checkpoint — 3 December 2026

The lightweight joint check found only four complete future days, 3–6 December.
Twelve reviewed entries fill only the missing 7–9 December slots: nine ordinary
posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages #49–51 at 20:30.
Existing entries and media remain unchanged. Provenance, source/final SHA-256
and visual review are in `docs/CHANNEL_BUFFER_20261203.md`. The offline audit
reports `ready:true` with no missing slot/image, collision or exact duplicate
through 9 December. This checkpoint does not prove deployment, runtime enablement or
Telegram delivery. No automation, website layout, advertising state or schedule
is changed.

## Buffer checkpoint — 6 December 2026

The lightweight joint check found only four complete future days, 6–9 December.
Twelve reviewed entries fill only the missing 10–12 December slots: nine ordinary
posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages #52–54 at 20:30.
Existing entries and media remain unchanged. Provenance, source/final SHA-256
and visual review are in `docs/CHANNEL_BUFFER_20261206.md`. The offline audit
must show no missing slot/image, collision or exact duplicate through 12 December
before release. This checkpoint does not prove deployment, runtime enablement or
Telegram delivery. No automation, website layout, advertising state or schedule
is changed.

## Buffer checkpoint — 9 December 2026

The lightweight joint check found only four complete future days, 9–12 December.
Twelve reviewed entries fill only the missing 13–15 December slots: nine ordinary
posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages #55–57 at 20:30.
Existing entries and media remain unchanged. Provenance, source/final SHA-256
and visual review are in `docs/CHANNEL_BUFFER_20261209.md`. The offline audit
must show no missing slot/image, collision or exact duplicate through 15 December
before release. This checkpoint does not prove deployment, runtime enablement or
Telegram delivery. No automation, website layout, advertising state or schedule
is changed.

## Buffer checkpoint — 12 December 2026

The lightweight joint check found only four complete future days, 12–15
December. Twelve reviewed entries fill only the missing 16–18 December slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#58–60 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261212.md`. The offline audit must show no missing
slot/image, collision or exact duplicate through 18 December before release.
This checkpoint does not prove deployment, runtime enablement or Telegram
delivery. No automation, website layout, advertising state or schedule is
changed.

## Buffer checkpoint — 18 December 2026

The lightweight joint check found only four complete future days, 18–21
December. Twelve reviewed entries fill only the missing 22–24 December slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#64–66 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261218.md`. The offline audit must show no missing
slot/image, collision or exact duplicate through 24 December before release.
This checkpoint does not prove deployment, runtime enablement or Telegram
delivery. No automation, website layout, advertising state or schedule is changed.

## Buffer checkpoint — 21 December 2026

The lightweight joint check found only four complete future days, 21–24
December. Twelve reviewed entries fill only the missing 25–27 December slots:
nine ordinary posts at 09:00, 14:00 and 19:30 plus three distinct Oki pages
#67–69 at 20:30. Existing entries and media remain unchanged. Provenance,
source/final SHA-256 and visual review are in
`docs/CHANNEL_BUFFER_20261221.md`. The offline audit must show no missing
slot/image, collision or exact duplicate through 27 December before release.
This checkpoint does not prove deployment, runtime enablement or Telegram
delivery. No automation, website layout, advertising state or schedule is changed.

## Buffer checkpoint — 24 December 2026

The joint check found four complete Bangkok-time days, 24–27 December. The
reviewed batch fills 28–30 December with nine ordinary posts at 09:00, 14:00
and 19:30 and separate Oki pages #70–72 at 20:30. See
`docs/CHANNEL_BUFFER_20261224.md` for image provenance and visual review.
Delivery is verified separately from source readiness.

## Buffer checkpoint — 27 December 2026

The joint check found four Bangkok-time days, 27–30 December. The batch fills
31 December–2 January with ordinary posts at 09:00, 14:00 and 19:30 and
Oki pages #73–75 at 20:30. Image provenance and visual review are in
`docs/CHANNEL_BUFFER_20261227.md`.

## Buffer checkpoint — 1 January 2027

The joint check found only two Bangkok-time days through 2 January. The batch
fills only 3–7 January: 15 ordinary entries at 09:00, 14:00 and 19:30 and
five distinct Oki pages #76–80 at 20:30. Previous posts and the two approved
New Year greetings are preserved. Image provenance, review and release evidence:
`docs/CHANNEL_BUFFER_20270101.md`. Source readiness is separate from delivery.
