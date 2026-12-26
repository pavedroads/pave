# Spec Delta

## Purpose
Every ask gets a number that tells its whole story. What a record holds: `company-specs/run-record`.

## ADDED Requirements

### Requirement: Every ask has a number before anything happens
Pave SHALL write down each ask that changes something, with its number, before anything happens. When a part of ours is silent, Pave says so (exit 9), and goes on later. The same ask again joins the first while that is open.

#### Scenario: OpenRiti stops in the middle
- **WHEN** OpenRiti stops answering during R-1042, and Leila types `pave app create refunds --type api` again
- **THEN** they see "R-1042 goes on. Waiting for OpenRiti. It is not you"

### Requirement: No question gets lost on a quiet connection
Pave's API and the portal SHALL keep a quiet connection open for 65 minutes. The gateway keeps it for an hour, so it never sends a question on one that is just being closed.

#### Scenario: A quiet connection stays open
- **WHEN** nobody asked anything for more than five seconds, and then the next question comes on the same connection
- **THEN** it gets its answer, and nobody reads that Pave is away

### Requirement: Pave asks for a yes and never gives one
`pave todo` SHALL list what waits for you, and each ask SHALL name who can say yes. `pave approve` and `pave refuse` open the page of `security-guardrails/approval`, and Pave goes on only when `pave-approval` says so. A refusal needs a reason and ends the ask.

#### Scenario: Somebody writes a yes into Pave's own data
- **WHEN** somebody who broke into Pave marks R-1077 as agreed
- **THEN** GitHub does not merge it without `approval`, and production starts nothing without a permit

### Requirement: A missing record is noticed
Pave SHALL send each line of a record at once to a copy outside the platform cluster that takes additions only, and compare both every night.

#### Scenario: Somebody deletes a record
- **WHEN** somebody with every right on Pave's database deletes R-1077
- **THEN** that night Security hears that it is missing, and the copy still has it

### Requirement: One command tells why something is here
`pave why` SHALL tell, for an app, a part of it or a version: why it is here, who asked and agreed, which rules it passed, with which exceptions, what it costs, whether it is still used, when a copy of its data was last brought back, and its run records. A team reads its own records, whoever is on call also those of incidents. Security and a guest read all.

#### Scenario: The auditor asks about a database
- **WHEN** the auditor types `pave why refunds/db`
- **THEN** they read "Leila asked for it on 4 March, in pull request 3. Sofia reviewed it. It costs £9 a month"

### Requirement: Everybody involved hears at once
When something goes live, comes back, is refused or stops, Pave SHALL tell whoever wrote it, read it and put it live, in a comment on the pull request or issue. Strangers can read that, so a typed reason stays in the record. It names an invented person without `@`, because on GitHub that name can be a stranger's, and tells whoever plays them.

#### Scenario: v1.2.0 comes back at night
- **WHEN** Chloe takes refunds back to v1.1.0 at 03:12
- **THEN** Owen and Sofia hear at once, with a link to R-1093

### Requirement: "That was not me" stops it at once
Whoever a record names SHALL be able to answer, alone, "that was not me" (`pave refuse`). Pave refuses what waits, goes back if that release runs, ends all their sign-ins and tells Security. Each yes of theirs not used yet is asked again, and the image is blocked until Security has read it (`security-guardrails/approval`).

#### Scenario: A release Leila did not ask for
- **WHEN** Leila hears that they asked for refunds v1.3.0, and answers "that was not me"
- **THEN** every call goes back to v1.2.1, Leila is signed out everywhere, and Amara and Daniel hear
