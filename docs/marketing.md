# What the evidence says about getting a build video watched

Notes kept while making the Winter Challenge videos. Views are not scored by the
judges; this is about the skill underneath, so the claims are separated from the
data on purpose.

## The first three seconds

The famous numbers are about ads, not organic video. Facebook/Nielsen (2015) found
viewers who watched under 3 seconds of an ad created up to 47% of campaign value;
TikTok says half an ad's impact lands in the first 2 seconds. Neither measures how
many people leave an organic video.

The closest public evidence from real organic play logs is Kuaishou's KuaiRand
dataset (Apr-May 2022, 1.04M recommended plays): 94.5% of viewers were still
watching at 1 second, 67.9% at 3 seconds, 46.0% at 10 seconds. When Kuaishou
swapped in a video the viewer had not been matched with, only 37.2% reached 3
seconds and the median play lasted 2.1 seconds. That random condition is the
closest thing to "a stranger meets your video".

Videos that held random viewers past 3 seconds got more distribution: the top
quarter took 2.7x the impressions of the bottom quarter (correlation, not proof).
Source: https://reelsbot.co/blog/first-three-seconds

## What that changes in a build video

- Open on the claim, not on the greeting. "Day 2, I'm building..." asks a stranger
  to care before giving them a reason. "This build update cannot be faked" gives
  them one.
- Do not open on the agenda or the architecture. Opening on how the system is built
  is the most common engagement killer in technical explainers; open on the
  outcome and let the architecture arrive as proof.
- The first screen has to answer three questions by second three: is this for me,
  what do I get, why believe you.
- Cut the picture in the opening. A single static card held for ten seconds is the
  shape of a video nobody finishes. The template now renders three 0.9 second
  frames before the body: the claim, the proof, the cost.
- Captions stay burned in. Reported uplift for captioned openings is large; it also
  matters here because the bounty requires subtitles.
- A hook that needs context fails cold. Test the opening line on someone who does
  not follow Solana; if they cannot say what is promised, rewrite it.

## Titles

A title that describes the video competes with every other description. A title
that opens a gap the video then closes pulls people in (information-gap theory;
thumbnail-title congruence research on how the gap must look resolvable). Practical
rule used here: name the outcome and leave the mechanism out.

- Describes: "Pitwall day 2 - adding a public page"
- Opens a gap: "The faucet refused. So I ran the chain myself."

## Post structure

Build-in-public posts that travel carry four things in this order: the claim, the
proof, a number, and an ask. Specific numbers beat vague progress by a wide margin
in reported engagement studies, and the proof link is what makes the claim
checkable.

Claim: the log is now on devnet. Proof: the transaction. Number: three entries,
one of them a failure. Ask: if you are building for the Winter Challenge, reply
and I will log your first entry for free.

## Posting time

Buffer's analysis of 8.7M tweets (Mar 2026) puts the strongest windows at Tuesday
9am, then Wednesday 10am and Wednesday 9am, with Wednesday, Tuesday and Thursday
the best days. The sample skews to Buffer's own users, so treat it as a prior, not
a rule. Source: https://buffer.com/resources/best-time-to-post-on-twitter-x/

For this project the audience is split: Superteam Vietnam is UTC+7, the Solana
builder crowd is mostly US and EU. A post at 09:00 Cairo is 14:00 in Vietnam and
07:00 UTC, which reaches Vietnam in the afternoon and the US before its morning.
That is the window being used, and it is a guess until there are a few posts to
compare.

## A second life

One post should be worth two. The plan: quote the original 24-48 hours later with
new evidence rather than a repost, and adapt the framing for LinkedIn instead of
copying the X version across. Reported experience is that an unchanged repost
loses most of its reach on a different platform.
