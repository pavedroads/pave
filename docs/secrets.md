# Secrets

A secret is a value that opens something: a key of a partner, a password. It never goes into Git, and nobody ever sees it again once it is set. Not you, not us.

## Give an app a secret

1. Write its name into `app.yaml`, under the component that needs it, and merge that change: `secrets: [CARD_PROCESSOR_KEY]`.
2. Set the value, for each place on its own:

   ```sh
   pave secret set refunds/CARD_PROCESSOR_KEY --env staging
   ```

   You type the value, or paste it, and see nothing. Afterwards it says how many letters it took, so you notice when some are missing. The app gets it at its next start.

A key of several lines comes best from its file: `pave secret set refunds/BANK_KEY --env staging < key.pem`. If your terminal can't paste several lines, the command says so and takes none of them.

For production somebody else from your team has to agree. Both of you see the same 16 letters: you in the terminal, they on the page where they say yes. Compare them. If they differ, somebody changed the value on its way, so say no and call Security.

## What happens to the value

Your laptop seals it before it leaves, for one app, one component and one place. Only that place can open it. Pave carries the sealed letter and can't read it.

## See what is set

```sh
pave secret list refunds
```

You see names, places and days, and never a value.

## From a script

The value comes through standard input, never on the command line, where others on the same computer could read it:

```sh
printf %s "$KEY" | pave secret set refunds/CARD_PROCESSOR_KEY --env staging
```

You typed a secret where it does not belong, into a file or a chat? Then it is no secret any more. Make a new one at the place where it comes from, set it here, and tell Security.
