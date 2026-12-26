# Spec Delta

## Purpose
Who somebody is, and for how long Pave believes it.

## ADDED Requirements

### Requirement: One sign-in for the working day
`pave login` SHALL sign somebody in with their second factor, for the command, the portal and OpenRiti, for ten hours at most, and say until when. The second factor SHALL be asked once more, after the ask, when somebody goes back a version, stops or starts something in production, or puts somebody out.

#### Scenario: Leila starts the day
- **WHEN** Leila types `pave login` at 08:00
- **THEN** they see "Signed in as Leila Haddad, engineer in checkout, until 18:00", and the portal opens without asking

#### Scenario: An agent on Chloe's laptop
- **WHEN** an agent there types `pave app pause payouts`, a minute after Chloe signed in
- **THEN** nothing stops until Chloe gives the second factor again

### Requirement: Real people come in with their GitHub account
The sign-in SHALL ask GitHub who a real person is, then ask for their second factor, and let in only an account whose number stands in `company-org` (`company-org/people`). Invented people have accounts of the sign-in's own, with stand-in second factors.

#### Scenario: A stranger tries it
- **WHEN** somebody signs in with a GitHub account whose number `company-org` does not know
- **THEN** nothing opens, and the page says whom to ask

### Requirement: Nobody stays in after they are out
Every pass that a sign-in gives SHALL last a few minutes, and be renewed only while the person is signed in. When somebody leaves, changes team or is put out, every door SHALL close within ten minutes, which is how long one pass lasts. Pave itself asks the sign-in every 30 seconds.

#### Scenario: Owen's laptop is stolen
- **WHEN** Amara puts Owen's account out at 17:20
- **THEN** by 17:30 no door opens for that laptop, and Owen's next sign-in needs a new second factor

### Requirement: Rights come from the merged file
What somebody may do SHALL come from the files on `main` in `company-org`, and never from a pull request, the sign-in or their own word.

#### Scenario: Somebody makes themselves an approver
- **WHEN** Owen writes `role: approver` for themselves in a branch of `company-org`
- **THEN** nothing changes until Security has agreed and it is merged

### Requirement: A guest reads, and is out by itself
A guest (`company-org/people`) SHALL read every run record, every rule and the page of every app, but no log and no open flaw, and change nothing. After their last day every door is closed.

#### Scenario: The day after
- **WHEN** the auditor types `pave why refunds/db` on 1 December, a day after the end in `company-org/guests.yaml`
- **THEN** exit 4: "Your time as a guest ended on 30 November. Ask Security"

### Requirement: People are counted, never accounts
Pave SHALL count the accounts of one person (`company-org/accounts.yaml`) as one, and an account that never signed in as nobody.

#### Scenario: Two accounts of one person
- **WHEN** somebody asks for a look inside refunds, and says yes to it with their other account
- **THEN** the yes is refused with 5: "You asked for this. Somebody else has to agree"

### Requirement: When the sign-in is down, nobody new comes in
While the sign-in is silent, Pave SHALL let nobody new in, accept a pass until it ends, and then answer 9. Whoever is on call goes back by hand (`platform-clusters/delivery`).

#### Scenario: The sign-in is down at noon
- **WHEN** Marta types `pave app status payouts` at 12:20, and the sign-in went down at 12:05
- **THEN** exit 9: "The sign-in does not answer. It is not you"
