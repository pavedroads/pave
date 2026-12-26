# Spec Delta

## Purpose
Nearly everything timed on Paved Roads starts from Pave, because GitHub's own timer can come hours late or not at all. Pave also makes sure that each run ended well, and tells people when it did not.

## ADDED Requirements

### Requirement: Timed runs start on time
Pave SHALL keep one list of timed runs, and start each within a minute of its time. Every hour: two checks in `company-org`. Every night: the paths, the whole site, the handbook's examples, the records, a copy of repositories and boards (`company-org/boards`). Every day: Porthos, the rules (`security-guardrails/rules`), on working days our own base. Every week: the tests of agents. Every month: `upkeep`, the ends of our bases, each copy of data brought back (`platform-clusters/three-clusters`).

#### Scenario: The hourly check in company-org
- **WHEN** it is 14:00
- **THEN** the check in `company-org` runs before 14:01, on `main`, and its run says that Pave started it

### Requirement: A run without a good end is told
Pave SHALL ask how each of these runs ended. After two hours without a good end, Platform hears of it, in working hours. The check on the approval machine asks GitHub by itself, so a break-in at Pave can't hide the silence. It also looks for the hourly test that production runs by itself (`platform-clusters/last-check`).

#### Scenario: Porthos hangs
- **GIVEN** the daily look of Porthos started at 06:00 and hung
- **WHEN** nobody has seen a good end by 08:00
- **THEN** at nine Tom finds one message with a link to the run, not one for each hour

#### Scenario: A run that never began
- **GIVEN** Pave asked GitHub at 14:00 to start the check of the settings in `company-org`
- **WHEN** GitHub has no run of it at 14:10, or knows no such workflow
- **THEN** Tom finds one message, "The run settings of company-org did not begin", and it closes itself when a run begins

### Requirement: GitHub's timer is the second way in
Every timed workflow SHALL also have GitHub's own timer, and Pave SHALL not start a run that the timer already began for the same time.

#### Scenario: Pave was down at 14:00
- **WHEN** GitHub's timer started the check of 14:00 at 14:37, while Pave was down
- **THEN** Pave sees that run when it is back at 14:50, and starts the next one at 15:00

### Requirement: After a break Pave catches up once
After it was down, Pave SHALL start each missed run once, however many times it was missed, unless GitHub's timer already did.

#### Scenario: A night without Pave
- **WHEN** Pave was down from 22:00 to 06:00
- **THEN** at 06:00 it starts the hourly checks once, not eight times, and the paths once

### Requirement: A practice app nobody uses goes
Pave SHALL retire a practice app that nobody changed or called for 7 days, and tell whoever made it. The one of the nightly run stays (`platform-archetypes/paths`).

#### Scenario: Owen forgot one
- **WHEN** nobody has changed or called `practice-owen` for 7 days
- **THEN** it runs nowhere any more, its repository is closed, and Owen can read why

### Requirement: What ends is asked about before it ends
Pave SHALL look daily at each end in our files, and act 90 days before for a base (`platform-images/end-of-life`), 60 for a partner (`security-guardrails/partners`), 30 for Platform's calendar (`company-org/wikis`), 14 for an agent (`platform-agents/identity-and-limits`), 7 for an exception (`security-guardrails/exceptions`). Twice a year it asks each lead to check the team file (`company-org/strong-accounts`). A new copy of a base starts Dependabot in each app on it (`platform-images/copies`).

#### Scenario: The end of java-25
- **WHEN** the end of java-25 is 90 days away
- **THEN** refunds has a pull request to the next base, and Checkout hears that nothing new ships on java-25 after it ends

### Requirement: A day in the calendar is told before it comes
Pave SHALL read `org/calendar.yaml` of `team-platform` every day, and open one card for each line and day: for the team in `who`, 30 days before, with a link to the page that says what to do. What comes back sooner than every two months is told 7 days before, because with 30 it would always be near. A day that passed and that nobody moved SHALL be told once more, as late. A line that nobody can read is named in the log and holds up no other.

#### Scenario: The domain ends
- **GIVEN** Platform's calendar says that `pavedroads.dev` ends on 24 December 2028
- **WHEN** it is 24 November 2028
- **THEN** one card for Platform names the day, where it comes from and the page with the steps
- **AND** on 25 December, when nobody moved the day, one more says that it is late

#### Scenario: Something comes back every two weeks
- **WHEN** Security looks at a line of the calendar every two weeks
- **THEN** its card comes 7 days before each day, and not all the time
