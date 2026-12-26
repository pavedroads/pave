# Spec Delta

## Purpose
The life of an app, from create to retire. Its file: `company-specs/app-file`.

## ADDED Requirements

### Requirement: Create makes a running app
`pave app create` SHALL ask for the purpose, the tier and the data, write the owner's line into `company-org`, wait until the repository `product-<type>-<name>` is there, fill it from `platform-archetypes/starter-code`, in Java or Node (`--language`), and have the first version running in development within 10 minutes. Then the code lies on the laptop too, in a folder that is called like the repository. The first component is called like its type. Nobody else has to agree.

#### Scenario: refunds starts
- **WHEN** Leila types `pave app create refunds --type api` at 10:00
- **THEN** by 10:10 its component `api` answers at `http://refunds.development.pavedroads.localhost:7080`
- **AND** its code lies in the repository `product-api-refunds`, and on Leila's laptop in the folder `product-api-refunds`

### Requirement: Limits come first
Pave SHALL first check the name (at most 20 characters, no `product-` in front, never used before, whatever the type, no clash inside OpenRiti), the team's budget and the rules. If one says no, nothing is made. When somebody else gets the name while the ask is on its way, the ask SHALL end, and nothing goes into their repository. `practice-` names are for practice only (`platform-archetypes/paths`).

#### Scenario: A taken name
- **WHEN** Ines types `pave app create payments --type web`
- **THEN** exit 3: "payments belongs to Checkout. A name is never given twice"

#### Scenario: Somebody else gets the name in between
- **WHEN** Leila starts refunds for Checkout, and `company-org` gets a line of Merchants for refunds before Pave writes its own
- **THEN** the ask ends with "refunds belongs to Merchants. A name is never given twice", and no starter code goes into their repository

#### Scenario: A name with product- in front
- **WHEN** Leila types `pave app create product-api-loyalty --type api`
- **THEN** exit 3: "An app has a name without product- in front. Take loyalty: its repository gets product- and the type by itself", and nothing is made

### Requirement: An app keeps its name when its repository gets another one
An app SHALL have one name, `refunds`, in its file, its addresses, its cells, its run records and every command. Only what GitHub makes is called like the repository. When that gets another name, versions, records and marks SHALL count on, and nobody is asked twice. For about a minute `company-org` says the new name and GitHub has only the old one: nothing SHALL end as failed because of that.

#### Scenario: A new repository name while a release runs
- **WHEN** Leila asked to release refunds v1.1.0, and its repository becomes `product-api-refunds` before Sofia says yes
- **THEN** v1.1.0 goes live, with its tag and its page in `product-api-refunds`, and Sofia was asked once

#### Scenario: Back to a version from before the new name
- **WHEN** Chloe goes back to v1.0.0, which was built when the repository was called `refunds`
- **THEN** every call is with the same image as then, and the list of versions tells how both went

#### Scenario: Somebody types the name of the repository
- **WHEN** Leila types `pave app status product-api-refunds`
- **THEN** they read the status of refunds

### Requirement: One list says which repository belongs to which app
Every part of Pave SHALL ask one list, made from `company-org/repositories.yaml`: which repository belongs to an app. When `company-org` has two lines for one app, whatever they look like, Pave guesses nothing: that app SHALL stand still until only one is left, and every other one goes on.

#### Scenario: Two lines for one app
- **WHEN** `company-org` says `product-web-refunds` beside `refunds` or `product-api-refunds`, and both build an image
- **THEN** neither runs as refunds, whoever asks about refunds reads why, its name is still taken, and payments goes on as before

### Requirement: Existing code joins unchanged
`pave app create` in a repository with code SHALL open one pull request that adds app.yaml and the pipeline, nothing else. A Dockerfile that fits none of the four types makes it `custom`, and Security agrees to that line. The repository is called `product-<type>-<name>`, like every other one, before its line comes into `company-org`.

#### Scenario: A Java service moves in
- **WHEN** a team runs it beside a Java service with its own Dockerfile
- **THEN** the pull request adds two files, and Daniel is asked about `custom`

### Requirement: Add writes on your laptop
`pave app add` SHALL write one new block into app.yaml on your laptop, and starter code for a component. Without a type it asks who starts the work. For a job it says in words when it runs next.

#### Scenario: payouts gets a job
- **WHEN** Marta types `pave app add payout-file --type job --schedule "30 2 * * 1-5"`
- **THEN** they read "02:30, Monday to Friday, London time. Next run: tomorrow"

### Requirement: Pause keeps everything
`pave app pause` SHALL stop an app or one job at once and keep its data, for one person alone (`security-guardrails/approval`). It stays stopped, also in a new version, until one of the team types `resume`. What Security stopped, only Security starts again. `start` runs a job by hand: one person for a missed or failed run, with the same key, two for an extra run in production.

#### Scenario: The bank asks to wait
- **WHEN** Chloe, on call, pauses payouts/payout-file at 02:10
- **THEN** no file is sent at 02:30, and Marta and Ravi hear why

### Requirement: Move changes both files with one ask
`pave app move` SHALL ask an approver of each team, then change the owner in `company-org` and right after it in app.yaml, so rights and alarms follow. The line in `company-org` comes first, because the check of the app reads it.

#### Scenario: reports goes to Checkout
- **WHEN** Marta asks to give reports to Checkout, and Sofia agrees
- **THEN** Checkout owns it, and Settlement can no longer change it

### Requirement: Retire says what would be lost
`pave app retire` SHALL list what would be lost, refuse while another app calls it, and ask a second person, one of the two an approver. Its data is locked and copied before anything goes (`platform-archetypes/resource-types`). Its line in `company-org` stays, with the day of its end, so nobody gets the name again. A practice app needs nobody.

#### Scenario: fees is still called
- **WHEN** Ravi types `pave app retire fees`
- **THEN** exit 6: "Not yet: payouts still calls it. Remove that line, then ask again. Marta or Chloe has to agree. The data stays, locked, for the 5 years in its file"
