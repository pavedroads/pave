# Spec Delta

## Purpose
How a secret gets to a program without anybody seeing it again, and how somebody looks inside a running app for one hour. In production both need a second person.

## ADDED Requirements

### Requirement: A secret has a name everybody sees and a value nobody does
`pave secret set` SHALL take a value only for a name that app.yaml lists, asked for without showing it, and put it into the secret store of that environment. No command, page or log shows it again, to anybody.

#### Scenario: Leila sets a key for staging
- **WHEN** Leila types `pave secret set refunds/CARD_PROCESSOR_KEY --env staging`
- **THEN** they type the value unseen, refunds gets it at its next start, and `pave secret list refunds` shows only its name, where it is set and since when

#### Scenario: A name app.yaml does not know
- **WHEN** Leila sets CARD_KEY
- **THEN** exit 3: "refunds has no secret called CARD_KEY. Did you mean CARD_PROCESSOR_KEY?"

### Requirement: A production secret needs a second person
Outside production one person is enough. For production the value SHALL be typed and sealed on the laptop first, and the command shows the first 16 letters of the sealed value's digest. Then another person who works on the app's code says yes, once both see the same letters. The permit names the app, the secret and this digest (`specs/evidence`), and production SHALL take no other. Pave carries value and permit, and can neither read nor exchange the value. The permit never goes into our store.

#### Scenario: A new key from the card processor
- **WHEN** Leila types the value of CARD_PROCESSOR_KEY for production, and Owen sees the same 16 letters and agrees
- **THEN** production has it, and the run record says who set it and who agreed, never the value

#### Scenario: Pave is broken into
- **WHEN** a thief in Pave hands in a value of their own with Owen's permit
- **THEN** production refuses it, because its digest is another one

### Requirement: One hour inside, and it ends by itself
`pave access request` SHALL open one app in production for one person for 60 minutes at most, once a second person agreed (`security-guardrails/approval`). Pave puts a tool image beside the program, and every command is recorded; if that can't be written down, the look closes. An alarm tells whoever is on call, past Pave.

#### Scenario: Yuki looks for stuck refunds
- **GIVEN** INC-209, and Sofia agreed at 14:12
- **WHEN** Yuki works in refunds in production
- **THEN** every command is in the run record, and at 15:12 it closes, even if Pave is down

### Requirement: What was open is changed afterwards
When a look ends, Pave SHALL change what is ours, such as the password of the app's database, without stopping the app. A key that belongs to a partner becomes a task for the same day.

#### Scenario: After Yuki's hour
- **WHEN** Yuki's hour ends at 15:12
- **THEN** the password of refunds/db is new and refunds goes on answering, and Checkout has a task to ask the card processor for a new key today

### Requirement: Without the approval machine nobody goes in
While `pave-approval` does not answer, Pave SHALL open no look and set no production secret, and say so with 9 and what still works.

#### Scenario: 02:40, and the approval machine is down
- **WHEN** Chloe asks to look inside refunds
- **THEN** exit 9: "The approval machine does not answer. Platform is on it. Going back still works: pave release rollback refunds"
