# Design

## Context
Pave runs in the platform cluster. The engine is OpenRiti v1.4.0-m.4. On 25 December only the sharing of calls was tried: 4,000 calls, as asked, none lost.

![The command, the portal and the approval machine call Pave's API, which opens and merges changes in platform-deployments. The API, the cell maker and the release controller never call each other. Each writes its own line into a note of the app, and OpenRiti runs what the cell maker writes.](../../../docs/drawings/programs.png)

## Goals / Non-Goals
**Goals:** one door for people, scripts and agents. No team waits for Platform. A break-in at Pave opens no lock in front of production.

**Non-Goals:** who must say yes (`security-guardrails/approval`), what a version means (`company-specs/release`), how a cell file (what runs in one place) becomes OpenRiti's objects (`platform-clusters/delivery`).

## Decisions

**One API behind every door,** in TypeScript on Node 26. The command is one file for each system. Looked at: a command that talks to GitHub, so wide rights on every laptop.

The whole command:
- you: `login whoami doctor why`, `pave todo`
- app: `create add run check list status logs open start pause resume move retire`
- team: `create add move remove away status open retire`
- release: `promote status list rollback`
- to ask: `partner request` (app or agent), `exception request` (for SEC-04 also the finding), `access request`; to answer: `approve`, `refuse`
- `secret set list`, `agent list pause resume`

**An ask is a short list of steps, written down before it starts.** PostgreSQL keeps it, and each step can run twice and does its work once. Looked at: a workflow engine, one more program.

**The release controller moves the calls.** The cell maker (`platform-clusters/delivery`) starts a new version on OpenRiti's second release line. It gets calls only once its copies are ready: in our trial an earlier share gave errors. After each step the controller waits 45 seconds before it looks, because figures came up to 30 seconds late. At the end the first line takes the new image. The share is not in Git, so going back needs no merge. When a release has ended, going back first starts the old version again. "Worse" means at least 3 bad calls and more than twice the old version's share of them, or slower than the goal and more than one and a half times as slow as the old version, because two equal versions never measure the same. Once all calls have moved, the old version's last figures count. Both rules look at the whole step and at the last five minutes, because half an hour of good calls would hide a version that begins to fail at its end. While the first line takes the new image, in seconds and at most ten minutes, Pave can go back and the emergency key cannot: its cell has no line then that surely runs the old version. Looked at: Argo Rollouts and Flagger, which want to own what OpenRiti owns.

**Pave asks GitHub.** 24 repositories once a minute are 1,440 questions an hour, and GitHub allows an App 5,000. Its call for a look names the finding of an exception (`security-guardrails/exceptions`). Looked at: GitHub calling us, at a public address.

**One list ties an app to its repository.** `api/apps.ts` makes it from `company-org/repositories.yaml`, and is the only place that builds the name of a repository or takes one apart. Everything that Pave keeps stands under the app's own name, so a new repository name changes no record, no mark and no key. The client of GitHub (`api/github.ts`) asks that list which names a repository can have now, the likeliest first. A token is made for a name, so the name that gets one is the right one. Looked at: following GitHub's own way from the old name to the new one. It works for reading, but no token is made for an old name, and images are not led on at all. An image counts only when its record has GitHub's number of the repository too, because an owner could make a new `payments` once the first one is called `product-api-payments`.

**Pave's GitHub key has a key service of its own** (OpenBao, sign only). A thief in the platform cluster can open pull requests and make a version, but give no yes.

**A yes for something that is no pull request** (a look inside, a production secret): `pave-approval` fetches the ask from our API, shows it and signs a short permit (`company-specs/evidence`), which production checks. A secret is sealed on the laptop with production's public key, built into the command. The permit names the digest of the sealed value, and comes to Pave with the answer, never into our store. Both people compare the first 16 letters of that digest: with fewer, a thief could find a value that fits.

**`pave app run` stays on the laptop.** Our database image runs there, in Docker or a program like it, and files of the team answer for what the app calls. Looked at: calls into development, which need a pass that names the person.

**The portal is OpenRiti's, with our own tabs.** They ask our API with the person's own sign-in, because OpenRiti would say yes to everything of ours. In OpenRiti itself people only read.

**Keycloak signs people in,** at work any OIDC provider. Real people come through GitHub and the App `sign-in`, which may do nothing. It waits for the owner's yes. Until then `porthos` is used. GitHub's token is thrown away once name and number are read. Keycloak also asks for the second factor once more, so going back needs no approval machine. A pass lasts ten minutes, and Pave looks up at each call what its owner may do. OpenRiti never asks again, so there it lasts four.

**Costs come from our own price list.** Looked at: OpenCost, for processor and memory only.

| Silent | A release on its way | A new ask |
|---|---|---|
| figures | back after 5 minutes, then waits | `promote` answers 9 |
| OpenRiti | the shares stay, by hand one goes back | kept, answer 9 |
| GitHub | goes on, or back, as the figures say; Git follows | kept, answer 9 |
| approval machine | goes on | nothing that needs a yes |
| Porthos, staging | goes on | two named people sign (`security-scanning/ready`) |
| sign-in | goes on, by hand one goes back | nobody new comes in |
| Pave | the shares stay, then goes on | waits. By hand one goes back or stops an app (`platform-clusters/delivery`), two owners go forward (`platform-deployments/cells`) |

## Risks / Trade-offs
- [Somebody breaks into Pave] → No yes and no permit come from it. It could stop apps, go back or change staging. GitHub and the clusters log that themselves.

## Not tried yet
Sections 1 and 7 of `tasks.md` try these first: delivery that leaves the shares alone, the App with its key service, a sealed secret that production opens, the recorded hour inside, a new database password without a stop, a sign-in that ends everywhere in five minutes, `pave app run`, and the command on macOS and Windows, which want a paid certificate.
