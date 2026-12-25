# Spec Delta

## Purpose
The life of an app, from create to retire. Its file: `specs/app-file`.

## ADDED Requirements

### Requirement: Create makes a running app
`pave app create` SHALL ask for the purpose, the tier and the data, write the owner's line into `org`, fill the repository from `golden-paths/starter-code`, in Java or Node (`--language`), and have the first version running in development within 10 minutes. The first component is called like its type. Nobody else has to agree.

#### Scenario: refunds starts
- **WHEN** Leila types `pave app create refunds --type api` at 10:00
- **THEN** by 10:10 its component `api` answers at `http://refunds.development.pavedroads.localhost:7080`

### Requirement: Limits come first
Pave SHALL first check the name (at most 20 characters, never used before, no clash inside OpenRiti), the team's budget and the rules. If one says no, nothing is made. `practice-` names are for practice only (`golden-paths/paths`).

#### Scenario: A taken name
- **WHEN** Ines types `pave app create payments --type web`
- **THEN** exit 3: "payments belongs to Checkout. A name is never given twice"

### Requirement: Existing code joins unchanged
`pave app create` in a repository with code SHALL open one pull request that adds app.yaml and the pipeline, nothing else. A Dockerfile that fits none of the four types makes it `custom`, and Security agrees to that line.

#### Scenario: A Java service moves in
- **WHEN** a team runs it beside a Java service with its own Dockerfile
- **THEN** the pull request adds two files, and Daniel is asked about `custom`

### Requirement: Add writes on your laptop
`pave app add` SHALL write one new block into app.yaml on your laptop, and starter code for a component. Without a type it asks who starts the work. For a job it says in words when it runs next.

#### Scenario: payouts gets a job
- **WHEN** Marta types `pave app add payout-file --type job --schedule "30 2 * * 1-5"`
- **THEN** they read "02:30, Monday to Friday, London time. Next run: tomorrow"

### Requirement: Pause keeps everything
`pave app pause` SHALL stop an app or one job at once and keep its data, for one person alone (`guardrails/approval`). It stays stopped, also in a new version, until one of the team types `resume`. What Security stopped, only Security starts again. `start` runs a job by hand: one person for a missed or failed run, with the same key, two for an extra run in production.

#### Scenario: The bank asks to wait
- **WHEN** Chloe, on call, pauses payouts/payout-file at 02:10
- **THEN** no file is sent at 02:30, and Marta and Ravi hear why

### Requirement: Move changes both files with one ask
`pave app move` SHALL ask an approver of each team, then change the owner in `org` and right after it in app.yaml, so rights and alarms follow. The line in `org` comes first, because the check of the app reads it.

#### Scenario: reports goes to Checkout
- **WHEN** Marta asks to give reports to Checkout, and Sofia agrees
- **THEN** Checkout owns it, and Settlement can no longer change it

### Requirement: Retire says what would be lost
`pave app retire` SHALL list what would be lost, refuse while another app calls it, and ask a second person, one of the two an approver. Its data is locked and copied before anything goes (`golden-paths/resource-types`). A practice app needs nobody.

#### Scenario: fees is still called
- **WHEN** Ravi types `pave app retire fees`
- **THEN** exit 6: "Not yet: payouts still calls it. Remove that line, then ask again. Marta or Chloe has to agree. The data stays, locked, for the 5 years in its file"
