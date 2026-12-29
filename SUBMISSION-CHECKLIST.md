# Submission checklist

Deadline: **11 January 2027, 16:00 UTC**. Keep the site live until at least 18 January.

Devpost refused automated reading (HTTP 403) on 30 December 2026, so the rules below that are
not in the public `agentic-web` repository come from research notes dated 29 December and
search summaries. **Owner: read the rules, resources and FAQ update pages before submitting**:
https://cognizant-agenticweb.devpost.com/rules and `/updates`.

## Entry requirements

| Requirement | State | Note |
| --- | --- | --- |
| Public agent network JSON, manifest, browser runtime, chat interface | done | |
| Spec MVP profile 0.2 or 0.3 | done | 0.3 |
| `check_site.mjs` passes | done locally | **needs owner:** rerun on the https address |
| Real model accepts the page's requests (`P2`) | needs owner | set `CONFORMANCE_OTARI_API_KEY`, rerun |
| CORS on public agent files | done | **needs owner:** confirm headers after deploy |
| Public website URL | needs owner | deploy `dist/` |
| Visitor brings own key, never sent to our server | done | no server; e2e checks where the key goes |
| No-key demo mode runs the network instructions | done | **needs owner:** check the FAQ wording allows a scripted model |
| Human approval step | done | two, both in code |
| Prompt injection resistance | done | tests and a visible scene |
| Open source with a licence | done | Apache-2.0 |
| Description with search keywords | done, draft | SUBMISSION.md |
| Screenshots | done | `screenshots/` |
| Video under 2 minutes, you explaining, on YouTube | needs owner | VIDEO.md |
| Devpost form | needs owner | |
| Code repository link | needs owner | create a public repo and push |

## Rules

| Rule | State |
| --- | --- |
| Work made or significantly updated inside the submission period (from 11 November 2026) | done: new project |
| Original work, reuse disclosed | done: README "Reused open source" |
| No third-party logos or trademarks, no copyrighted music | done in the site; **needs owner** in the video. Provider names appear only in the key settings |
| Entrant is of age, and not a Cognizant employee | needs owner |
| Sponsor gets promotional rights over name, voice and entry | needs owner to accept |
| Live until judging ends | needs owner |

## Judging (equal weights)

Stage 1 conformance, technical use of the spec, design, potential impact, quality of idea.
SUBMISSION.md answers each by name.

## Before publishing

- [ ] Commits carry this machine's git identity, including its email. Change it first if the
      public history should not show that address.
- [ ] Fill every `[OWNER: ...]` in SUBMISSION.md and README.md.
- [ ] Try the published site with your own key and write what happened in README "Limits".
- [ ] Optional: list the site in `docs/agentic_websites.md` of the agentic-web repository.
