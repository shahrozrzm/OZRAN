# Project verification

> **Approval by OZRAN staff is a listing decision, not a security audit and not a guarantee of safety.** This sentence is shown on every project page (`launchpad.verification.notAudit`) and in the admin approval dialog.

## 1. Statuses

| Stored status | Shown publicly as | Meaning |
|---|---|---|
| `DRAFT` | **Unreviewed** | Not submitted. OZRAN has checked nothing. |
| `PENDING_REVIEW` | Pending review | Submitted by the owner, who accepted the launchpad terms (version recorded). No decision yet. |
| `APPROVED` | Approved for listing | A reviewer looked at the submission and allowed listing. |
| `REJECTED` | Rejected | Not approved. The reason is shown to the owner only. |
| `SUSPENDED` | Suspended | Removed from discovery and not editable. A reason is required. |

**Visibility.**
- Approved projects are public.
- Other statuses are visible only to the owner and moderators.
- On curve pages, a curve with no approved project is labelled "unreviewed".

## 2. Flow and rules (enforced in `POST /api/admin/projects/{id}/review`)

**Who can decide.** Only holders of the `admin.projects.moderate` permission. Every decision is written to the audit log.

| Decision | Requirements |
|---|---|
| approve | only from `PENDING_REVIEW`; may record a checklist |
| reject | a reason is required |
| suspend | a reason is required; the project is also removed from featured |
| reinstate | only from `SUSPENDED`; it goes back to **review**, not to approved |
| feature | only for approved projects |

**Every status change:**
- creates a `ProjectReview` row: from, to, time, note, checklist and reviewer;
- notifies the owner, for approve, reject and suspend.

**Admin checklist.** The approval dialog lists eight items. The ticks are shown publicly with the approval as "what the reviewer checked", never as "guaranteed". All eight are recorded, ticked or not:
1. identity and contact;
2. website;
3. socials;
4. team;
5. tokenomics;
6. mint and freeze authority;
7. liquidity plan;
8. vesting disclosed.

## 3. Public review history

`GET /api/projects/{id}/reviews` returns each status change with its time, whether it came from the owner or a reviewer, and the checklist.

**Notes:**
- Notes are returned only to the owner and moderators, because a rejection reason can be personal.
- The project page shows this in the **Project verification** card: status, explanation, disclaimer, checklist and history.

## 4. What this is not

- It is not a code audit. Nothing in the review reads smart-contract code.
- It is not identity verification beyond what the project lists.
- It is not an input to the Trust Score's points. A suspension does count against the creator's OZRAN record (`creatorHistory`) as a fact.

## 5. Feature status

| Item | Status |
|---|---|
| Statuses, transitions, required reasons, reinstate-to-review | Implemented · Integration tested (`tests/integration/project-review.db.test.ts`, real database) |
| Review history API with notes hidden from the public | Implemented · Integration tested |
| Public verification card, admin checklist dialog, 6 locales | Implemented · type-checked, linted, i18n-checked · checked on the local server |
| Independent audit of listed projects | Not implemented (not offered; approval is never described as one) |
