# Spec Delta

## Purpose
The one command for everything a team does with the platform. Its answers: `company-specs/pave-api`.

## ADDED Requirements

### Requirement: Every command reads the same way
Every command SHALL read `pave <thing> <what to do> <name>`, except a few, such as `pave login`. The help shows what your role can do. A word it does not know is refused with the one that was probably meant.

#### Scenario: A word from another tool
- **WHEN** Owen types `pave release deploy refunds`
- **THEN** exit 3: "deploy is not a word here. Did you mean promote?"

### Requirement: The same four flags everywhere
Every command that changes something SHALL take `--plan` (say what would change, change nothing), `--wait` (until it is ready), `--json` (for a script, asks nothing) and `--reason`.

#### Scenario: Leila looks first
- **WHEN** Leila types `pave app create refunds --type api --plan`
- **THEN** they see all that would be made, first of all "repository pavedroads/product-api-refunds", then "about £15 a month", and nothing is made

### Requirement: Every end says whose turn it is
A command SHALL end with an exit code and one sentence: your turn (3, 4, 5), a rule's (6), ours (9) or time's (10), what is done, what is not, what comes next, and its page (`company-handbook/pages`).

#### Scenario: A typing mistake
- **WHEN** Leila runs `pave app check`, and app.yaml says openFor
- **THEN** exit 3, as on the pull request: "app.yaml line 11: openFor is not a key. Did you mean openTo?"

#### Scenario: The image registry is down
- **WHEN** it does not answer while Ravi creates an app
- **THEN** exit 9: "It is not you. Platform is on it: INC-212. Done: repository, owner, pipeline. Not yet: the first version. Run the same command again. It carries on"

### Requirement: pave doctor looks at your side
`pave doctor` SHALL check the version of the command, the sign-in, what this repository needs, whether Pave and GitHub answer, and whether Pave has worked with the clusters in the last five minutes. It says what to do, and changes nothing.

#### Scenario: Owen's laptop
- **WHEN** Owen's command is two versions old, and GitHub is down
- **THEN** doctor says how to update it, and "GitHub does not answer. It is not you"

### Requirement: An app runs on a laptop
`pave app run` SHALL start the app from the code on the laptop, with a small database of its own and the app's test data. It SHALL play each app and partner that the app calls, from a file that the team keeps: `tests/stand-ins/<name>.json`. Without it a call fails, and the answer names the file. The app reaches no other app and no database of ours, and each secret has a made-up value. For each caller in `openTo` it prints a ready call, with a pass for this run.

#### Scenario: Yuki tries refunds
- **WHEN** Yuki types `pave app run` in refunds
- **THEN** it keeps its data on their laptop, and `tests/stand-ins/payments.json` answers for payments

### Requirement: pave team changes the team's file
`pave team` SHALL write each change as one pull request in `company-org`: the line in the team's file, and the number of an account that comes or leaves for good. It asks whoever has to agree (`security-guardrails/approval`). Whoever creates a team leads it as approver. `status` shows who has not accepted yet. `retire` SHALL refuse (exit 6) while the team has an app.

#### Scenario: Ines begins alone
- **WHEN** Ines, in no team, types `pave team create merchants --buddy checkout`
- **THEN** one person from Security is asked, then Ines leads a team of one, with a board and a wiki
