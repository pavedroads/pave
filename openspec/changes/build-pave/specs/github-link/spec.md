# Spec Delta

## Purpose
How Pave works with GitHub: it asks for news, opens and merges pull requests, and reads what workflows ask for.

## ADDED Requirements

### Requirement: Pave asks, and GitHub never calls
Pave SHALL ask GitHub for news of every repository, and notice a merge, a pull request, a comment or a finished run within a minute. It offers no address that anybody outside could call. What a stranger writes on GitHub starts nothing. A run in the repository `product-api-refunds` is news of the app refunds.

#### Scenario: The build of refunds ends
- **WHEN** it ends at 10:04:20
- **THEN** by 10:05:20 Pave has found its request, and starts that version in development

### Requirement: What changed a moment ago counts for a release
Pave MAY answer from what it read on `main` in the last 15 seconds. Before a version goes live, it SHALL read what stands there at that moment, also while an older question to GitHub is still on its way.

#### Scenario: Security blocks an image in the last second
- **WHEN** the line that blocks the image of refunds v1.1.0 is merged at 10:04:20, and that release would begin at 10:04:21
- **THEN** it does not begin: "The image of v1.1.0 is blocked. Security says why"

### Requirement: A workflow's request counts only for what its run is
Pave SHALL read `ask` in the file that a run left behind (`company-specs/pave-api`), ask GitHub what that run is, and do no more than it may ask for: `image` for the shared build on `main`, `preview` for a branch, `version` for a tool's build, `copy` for `platform-images`, `news` for `company-org`, `site` for a team's wiki. A copy of the repository (a fork) gets nothing, whatever its branch is called. Each request is done once, also when the run starts again or its repository gets another name.

#### Scenario: The build of refunds is started again
- **WHEN** Leila starts the last build of `main` again
- **THEN** refunds runs in development as before, with no second run record

### Requirement: A build waits for its version of the shared build
Pave SHALL leave a build open while the only thing it lacks is that its version of the shared build counts here (`build-versions.yaml` in `security-guardrails`). It writes down once what the build waits for. After three days it looks at that build no more, unless somebody starts it again.

#### Scenario: Built with a version that does not count yet
- **WHEN** a build of refunds with v1.1.0 of the shared build ends at 10:04, and Security adds v1.1.0 to `build-versions.yaml` at 11:00
- **THEN** nothing of it runs before 11:00, and then it goes to development by itself, once

### Requirement: An image belongs to the app whose repository built it
Pave SHALL take an image for an app only when the shared build made it from `main` of the app's repository, and its build record names that repository as it is called now, or as it was called when that image was built, and has GitHub's number of it. No other name counts, and no other repository that takes the name later.

#### Scenario: Built while the name changed
- **WHEN** a build of refunds begins in `refunds` and is signed in `product-api-refunds`
- **THEN** it runs as a version of refunds, and one whose record names `product-api-payments` never does

#### Scenario: Somebody takes the old name
- **WHEN** refunds has moved to `product-api-refunds`, and somebody makes a new repository called `refunds` and builds an image there
- **THEN** that image never runs as refunds, although its record says `refunds`

### Requirement: One token for one repository, for one hour
Pave SHALL work as the App `pave`, with a token for one repository, the rights of that one call, and one hour at most. When GitHub leads a change on to the new name of a repository, the change is sent there again, whole, and never to another host. The App's key stays in a key service of its own, which signs for Pave and never gives it out.

#### Scenario: A stolen token
- **WHEN** somebody steals the token Pave uses to merge R-1077 in `platform-deployments`
- **THEN** it opens no other repository, gives no yes, and ends after an hour

### Requirement: Pave merges only what was agreed
Pave SHALL open pull requests in the name of whoever asked. It SHALL merge only what it opened itself, and small updates at level 3 (`platform-agents/levels`), and only when the check `approval` of the App `pave-approval` lets exactly this commit in, as `success` or `neutral`. What anybody else opened, a person merges on GitHub. Pave sets no check, gives no review and goes around no rule.

#### Scenario: A commit after the yes
- **WHEN** Sofia said yes to pull request 41 of refunds, and Owen pushes one more commit
- **THEN** nobody can merge it, and Sofia is asked again

### Requirement: A stop sign stays until a person takes it back
Pave SHALL never take back a "Request changes". Whoever clicked it, or whoever wrote the change, takes it back on GitHub. Going back a version never waits for it.

#### Scenario: Owen says yes after all
- **WHEN** Owen, who clicked "Request changes", says yes to the mended version
- **THEN** the merge still waits until Owen, or the writer, takes the stop sign back on GitHub

### Requirement: Without GitHub nothing is lost or done twice
While GitHub or that key service does not answer, Pave SHALL keep every ask, answer 9 with what is done and what is not, and carry on where it stopped. Half an answer counts as none: nothing is removed because of it.

#### Scenario: Ravi starts an app
- **WHEN** Ravi types `pave app create fees --type api` and GitHub does not answer
- **THEN** exit 9: "GitHub does not answer. It is not you. Done: name, budget. Not yet: the repository"
- **AND** when GitHub is back, Pave carries on by itself, and there is one repository
