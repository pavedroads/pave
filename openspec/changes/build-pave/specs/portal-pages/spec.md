# Spec Delta

## Purpose
What people see in the portal: apps, teams, a map, our images.

## ADDED Requirements

### Requirement: Every app has a page from its first minute
Pave SHALL give each new app a page with its overview and the tabs Cost, Objectives, Releases, Security and Why, beside OpenRiti's Deploy, Logs, Metrics and Traces, which change nothing. A card with nothing yet says what it waits for.

#### Scenario: refunds is eight minutes old
- **WHEN** Leila opens the page of refunds
- **THEN** they see it running in development, and on the card for calls "waits for the first call"

### Requirement: The overview answers the first questions
The overview, and `pave app status` in short, SHALL show which version runs where, whether the app keeps its promise over 30 days, calls a minute, its parts, its cost, its last change, what Porthos says, and each partner's calls, failures and cost. It links runbook and code.

#### Scenario: Owen looks at refunds
- **WHEN** Owen opens refunds in the morning
- **THEN** they see v1.2.0 in all three places, 99.98% of a goal of 99.9%, £38 a month, and "ready, looked at 06:00"

### Requirement: Releases tells how each version went
The Releases tab SHALL list each version with its label, who wrote, read and put it live, how far its calls came, and its run record.

#### Scenario: After the night of INC-209
- **WHEN** Sofia opens Releases at 09:00
- **THEN** v1.2.0 says "went back at 03:12, Chloe Dubois, INC-209, R-1093", and v1.1.0 is Latest

### Requirement: The portal decides nothing
The portal SHALL ask the Pave API with the person's own sign-in, and show only what they may see. What an issue may not say in public (`platform-clusters/alarms`) stands here. A button that needs a yes opens the page of `security-guardrails/approval`.

#### Scenario: Ines opens refunds
- **WHEN** Ines of Merchants opens the logs of refunds
- **THEN** they read only "Logs of refunds are for Checkout and who is on call"

### Requirement: Every team has a page and a morning list
Each team SHALL have a page with its apps, people, budget, cost, board and wiki, and what waits for its approvers. At nine on working days Pave SHALL put the morning list there: alarms of `low` apps, messages put aside, updates that wait, findings with their last day, and what merged by itself. A person sends such a message again, or drops it with a reason.

#### Scenario: Marta's morning
- **WHEN** Marta opens the page of Settlement
- **THEN** they see "£392 of £400", one change that waits for an approver, and a message that failed five times

### Requirement: One map, and one list of images
The portal SHALL draw one map of all apps and partners from `openTo` and `calls` (`company-specs/app-file`). Another page SHALL list each approved image with its end, the next base, and the apps on it with their teams (`platform-images/end-of-life`), and what we turned down and why (`platform-images/approved-list`).

#### Scenario: Before payments changes
- **WHEN** Leila opens the map at payments
- **THEN** they see its callers, merchant-app and refunds, and whom it calls: ledger and the card processor

### Requirement: Old figures say how old they are
When a source does not answer, a card SHALL show its last figures with their time and whose turn it is, and never nothing as zero.

#### Scenario: The figures of production stop
- **WHEN** no figures arrive after 14:05
- **THEN** the card says "41 calls a minute at 14:05. No newer figures. Platform knows: INC-214"
