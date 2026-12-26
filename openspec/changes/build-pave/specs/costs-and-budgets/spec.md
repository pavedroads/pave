# Spec Delta

## Purpose
What each app costs in pounds, what a change will cost before it is made, and what happens when a team reaches its budget. The budget itself is a line in the team file (`company-specs/team-file`).

## ADDED Requirements

### Requirement: Every app has its cost in pounds
Pave SHALL work out the cost of each app from what its copies, databases, topics and files ask for, plus its share of the platform, times one price list that Platform keeps. The cost is shown for each app and each environment, and for the whole team.

#### Scenario: What refunds costs
- **WHEN** Leila opens the Cost tab of refunds
- **THEN** they read "£38 a month: running £23, database £9, shared £6"

### Requirement: A change says its cost before it is made
`pave app create`, `pave app add`, `pave app check` and every release request SHALL say how many pounds a month the change adds or saves.

#### Scenario: A third copy
- **WHEN** Sofia looks at R-1077, which takes the api of refunds from 2 copies to 3
- **THEN** the request says "about £5 a month more"

### Requirement: The budget stops a new app and nothing else
Pave SHALL refuse to create an app that would take its team over its budget, before anything is made. It never holds up a release, a mend or going back: there it tells the team's lead what the change costs above the budget.

#### Scenario: Ravi starts fees
- **GIVEN** Settlement uses £392 of its £400 a month
- **WHEN** Ravi types `pave app create fees --type api`
- **THEN** exit 6: "Settlement has £8 left, and fees costs about £14 a month. Ask for more in company-org/teams/settlement.yaml", and nothing is made

#### Scenario: Two new apps for the last pounds
- **GIVEN** Settlement has £20 left
- **WHEN** Ravi and Marta each ask for a new app of £14, in the same minute
- **THEN** one of them gets it, and the other reads "Settlement has £6 left, after £14 for what is on its way"

#### Scenario: A release over the budget
- **WHEN** a release of payouts takes Settlement to £403
- **THEN** it goes live, and Marta hears "Settlement is £3 over its budget"

### Requirement: The price list is checked against the real bill
Each month Pave SHALL compare its own figures with the bill that Platform enters, show the difference on the cost page, and never change a past month. Estimated figures are marked as such, in the demo all of them, because it gets no bill.

#### Scenario: November
- **WHEN** Tom enters November's bill of £1,940, and Pave had worked out £1,812
- **THEN** the page says "the bill was 7% higher", and Platform decides whether the price list changes from December on
