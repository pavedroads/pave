# Spec Delta

## Purpose
How a version reaches every customer, and comes back.

## ADDED Requirements

### Requirement: A merged change reaches staging by itself
Pave SHALL start each image built from `main` in development and, once it is healthy and answers, in staging. Then it asks Porthos to look. In both a job runs twice: the second run must change nothing.

#### Scenario: Ready before anybody asks
- **WHEN** Leila's change had 30 healthy minutes in staging, and Porthos says ready
- **THEN** the status says "v1.1.0 can go to production"

### Requirement: A promote checks, freezes and asks
`pave release promote` SHALL take the draft of the image in staging, and refuse (exit 6) without 30 healthy minutes there and `ready`, unless two people signed (`security-scanning/ready`), or when it calls an app or partner not open to it in production. Pave writes the ask's number into that draft, which freezes version, image and values, and asks for a yes with a request (`platform-deployments/change-by-request`). After a no the number comes out, and the draft goes on. The next release waits.

#### Scenario: Leila asks
- **WHEN** Leila types `pave release promote refunds`
- **THEN** they see "copies 2 to 3, REFUND_WINDOW_DAYS 90 to 120, read by Sofia, error budget 82% left", and Sofia and Yuki are asked

### Requirement: The tag stands on what was agreed
After the yes Pave SHALL publish the version (`company-specs/release`), a tool's once it is built (`platform-workflows/tool-release`). The tag SHALL stand on the commit that was agreed to and built, whatever the draft says.

#### Scenario: Something moves after the question
- **WHEN** Owen merges a `minor` while Sofia reads R-1077, and a thief points the draft to a branch
- **THEN** v1.1.0 is still what Sofia saw, and Owen's change waits for v1.2.0

### Requirement: Calls move in three steps, and back by themselves
Once its copies are ready, Pave SHALL send a version 10%, 50%, then all calls, each step after 10 minutes and 200 calls. With fewer calls it waits, `pave release status` says why, and after a day an approver is asked. If it does worse than the old version, or no figures come for 5 minutes, every call SHALL go back within 5 minutes. After 30 more healthy minutes it is Latest. A worker runs one new copy beside the old ones for 10 healthy minutes, and a first release stays closed as long.

#### Scenario: Worse than the old one
- **WHEN** at 10% the new version fails 6 of 150 calls, the old one 2 of 1,350
- **THEN** the old one gets every call back

#### Scenario: The figures stop
- **WHEN** no figures come for 5 minutes, and v1.1.0 has 50%
- **THEN** v1.0.0 gets every call, and v1.1.0 begins at 10% once there are figures

#### Scenario: Somebody watches
- **WHEN** v1.1.0 has 10 of 100 calls since 06:29, and Leila opens Releases or types `pave release status refunds`
- **THEN** they read "v1.1.0 gets 10 of 100 calls since 06:29. It failed 0 of 32 calls, and v1.0.0 0 of 320. 50 of 100 from 06:39 on at the earliest, if it does no worse than v1.0.0"

### Requirement: One person goes back, alone, at once
`pave release rollback` SHALL let one engineer or approver of the team, or whoever is on call, bring back one of the last two healthy versions. The calls move first, so it needs neither GitHub nor the approval machine. Only image, calls, uses, settings, secrets and schedule go back. The database stays, so a version must work with the tables of the next one. The older version is Latest again, and the page of the newer one says when, with the number, such as INC-209.

#### Scenario: 03:12
- **WHEN** refunds v1.2.0 fails 4 in 100 calls, and Chloe, on call, types `pave release rollback refunds --reason INC-209`
- **THEN** within 5 minutes every call is with v1.1.0 (R-1093)

### Requirement: The README opens with who calls whom
The README SHALL open with a drawing of Pave's programs, the note in which they meet, and where a yes comes from. It SHALL have a box for every program that `main.ts` can start, and each box SHALL lead to its folder.

#### Scenario: A fifth program
- **WHEN** Mateo adds a program to `main.ts`, and leaves the drawing as it was
- **THEN** the test fails, and names the program

#### Scenario: A release stands still
- **WHEN** Elin opens the README for the first time, because the share of a release does not move
- **THEN** the drawing shows that the release controller writes `state`, and leads to `releases/`

### Requirement: A drawing shows every step of a release
Below "How a release moves" the README SHALL show each step of a release in production, and every way back. The drawing SHALL know every step that `releases/releases.ts` knows, and no other.

#### Scenario: A step at 25 of 100 calls
- **WHEN** somebody adds a step between 10 and 50, and leaves the drawing as it was
- **THEN** the test fails, and names the step
