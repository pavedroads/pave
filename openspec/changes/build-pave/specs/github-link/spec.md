# Spec Delta

## Purpose
How Pave works with GitHub: it asks for news, opens and merges pull requests, and reads what workflows ask for.

## ADDED Requirements

### Requirement: Pave asks, and GitHub never calls
Pave SHALL ask GitHub for news of every repository, and notice a merge, a pull request, a comment or a finished run within a minute. It offers no address that anybody outside could call. What a stranger writes on GitHub starts nothing.

#### Scenario: The build of refunds ends
- **WHEN** it ends at 10:04:20
- **THEN** by 10:05:20 Pave has found its request, and starts that version in development

### Requirement: A workflow's request counts only for what its run is
Pave SHALL read `ask` in the file that a workflow left in its run (`specs/pave-api`), ask GitHub what that run is, and do no more than it may ask for: `image` for the shared build on `main`, `preview` for a branch, `version` for a tool's build, `copy` for `images`, `news` for `org`, `site` for a team's wiki. A copy of the repository (a fork) gets nothing, whatever its branch is called. Each request is done once, also when the run starts again.

#### Scenario: The build of refunds is started again
- **WHEN** Leila starts the last build of `main` again
- **THEN** refunds runs in development as before, with no second run record

### Requirement: One token for one repository, for one hour
Pave SHALL work as the App `pave`, with a token for one repository, the rights of that one call, and one hour at most. The App's key stays in a key service of its own, which signs for Pave and never gives it out.

#### Scenario: A stolen token
- **WHEN** somebody steals the token Pave uses to merge R-1077 in `deployments`
- **THEN** it opens no other repository, gives no yes, and ends after an hour

### Requirement: Pave merges only what was agreed
Pave SHALL open pull requests in the name of whoever asked. It SHALL merge only what it opened itself, and small updates at level 3 (`agents/levels`), and only when the check `approval` of the App `pave-approval` lets exactly this commit in, as `success` or `neutral`. What anybody else opened, a person merges on GitHub. Pave sets no check, gives no review and goes around no rule.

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
