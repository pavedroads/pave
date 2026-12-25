# The portal

One place to see every app: which version runs where, whether it keeps its promise, what it costs, and why it exists.

It is OpenRiti's own portal, which is made with Backstage, with our pages in it. The catalogue, Deploy, Logs, Metrics and Traces are OpenRiti's. All others are ours: the first page with what waits for you, the overview of an app, Cost, Objectives, Releases, Security, Why, the pages for teams, the map, the run records, the images and Create.

The portal decides nothing. Our pages ask Pave with the pass of the person who is signed in, and show what comes back. A button that needs a yes opens the page for approvals.

An app has one address that never changes, `/apps/NAME`. It works from the minute in which somebody asked for the app. As soon as the app runs somewhere, it leads to the page in OpenRiti's catalogue, which has all the tabs.

## Try it

You need Docker. Nothing else: the sign-in, OpenRiti and Pave are played by stand-ins, with the five apps of our example company.

```
./try image    builds the image from nothing: up to 9 minutes the first time, later one or two
./try up       starts it: open http://portal.pavedroads.localhost:7090 and choose who you are
./try test     all tests: the words, the stand-in, then every page in a real browser
./try down     takes away everything that it started
./try list     makes yarn.lock again: see "A new version of OpenRiti"
```

There are seven moments. Choose one at <http://api.pavedroads.localhost:7090/stand-in>: an app that is eight minutes old, a quiet morning, the morning after INC-209, a release that is half way, figures that stop, OpenRiti silent, and the first day of Pave itself, when it knows no figures yet.

`./try test` leaves a picture of each page that it opened in `test/pictures`. Look at them: a test does not see that something is ugly.

## Change it

| You want to change | Look here |
|---|---|
| a page | `plugin/src/<Name>Tab.tsx` or `<Name>Page.tsx` |
| a word, a time, a figure | `plugin/src/words.ts`, tested in `test/words.test.ts` |
| a card, a table, a colour | `plugin/src/look.tsx`. Colours come from the theme, so light and dark both work |
| what a page asks Pave | `plugin/src/answers.ts`: every call and every field, and nothing else is read |
| the menu | `plugin/src/SideMenu.tsx` |
| which of OpenRiti's tabs are shown | `portal.patch`, the part for `app-config.production.yaml` |

Then `./try image` and `./try test`. The build checks the types too.

Five habits keep the pages honest:

- One call fills one page. If a page needs a new field, Pave gives it in the same answer.
- A card with nothing yet says what it waits for. It never shows nothing as zero.
- Old figures carry their time and say whose turn it is.
- A no is shown in the words that Pave gave.
- Pave does not know everything. A page holds when a field is missing, and then says nothing about it. The first day in the stand-in (`stand-in/first-day.ts`) leaves out all that the contract lets Pave leave out.

## How it is put together

`make.Dockerfile` fetches the portal that OpenRiti gives to everybody who wants their own ([portal-template](https://github.com/openriti-platform/portal-template), v1.4.0-m.4, at one commit), applies `portal.patch`, puts our package `plugin` beside it, and builds. What comes out lies in `build/`, and `Dockerfile` only copies it onto our image of Node, like every image that is signed here. The patch is short:

| In | What |
|---|---|
| `packages/app/package.json` | the name of our package. Backstage finds the pages in it by itself |
| `app-config.production.yaml` | our name and sign, the tabs we do not show, what the search finds, the way to Pave, how long a quiet connection stays open, and what is switched off in the server: sources that somebody adds by hand, and documentation |
| `packages/backend/package.json` | the server no longer brings along the packages of the pages |
| `package.json` | one version of the database driver, the one that knows Node 26, and three packages in a version without serious known flaws |

The way to Pave is Backstage's own proxy: `/api/proxy/pave/…` goes to `PAVE_API_URL` and carries the person's pass. It lets only reading through, and one more thing: a message that was put aside is sent again or dropped.

In OpenRiti's own pages people only look. That is not the portal's doing: OpenRiti gives them the right to look and no other. Its buttons that would refuse everybody are not shown: Deploy and Settings are pages of ours, and `openriti-words.mjs` takes "Delete" out of the menu behind the three dots.

What stands in the catalogue comes from OpenRiti and from the files in the image. Backstage can also read sources that people add, and make documentation out of their repositories. We use neither, so both are off, and `./try test` looks whether they still are.

`openriti-words.mjs` also changes a few words of OpenRiti's pages before they are made: an app is an app there and not a "project", and `pavedroads` is an organisation and not a "namespace". It names the files and each word. If a new version of OpenRiti says it in another way, the build stops there.

## A new version of OpenRiti

1. Put the commit of its new tag into `make.Dockerfile`, and the new version into `plugin/package.json`.
2. `./try list` makes `yarn.lock` again, in less than a minute. If a line of the patch no longer fits, `git apply` names it. Change that line in the template by hand and make the patch again with `git diff`.
3. If the command ends with something that is `left`, tell Security in private: see below.
4. `./try image`. If a word of `openriti-words.mjs` is gone, the build names its file.
5. `./try test`, and look at the pictures.

The portal and OpenRiti have to have the same version. The chart hands over its own command, and `start.mjs` understands it, so nothing else changes in the cluster.

**The list of packages.** `yarn.lock` is OpenRiti's own list, with what our package needs. In the one of v1.4.0-m.4, 57 packages have a serious known flaw, and our rule SEC-04 gives us 14 days from the day a mend exists. So `./try list` begins with OpenRiti's list, and in the place of a flawed package it takes a version without the flaw, wherever those who ask for it allow one: one that OpenRiti's list has already, or else the newest, and none that is younger than a week. Every other package stays at the version that OpenRiti chose, apart from what the mended ones need themselves.

Do it with each new OpenRiti, and also in between, when Porthos finds a flaw in the image. Porthos looks every day, but it does not see what is built into the pages. This command does: it asks npm about the whole list. Dependabot can mend nothing here, because the `package.json` files that belong to the list come from OpenRiti's template.

Sometimes `./try list` alone does not get there: those who ask for a package do not allow the version with the mend, or a package without a flaw of its own holds on to an old one that has one. A line in `resolutions` of `package.json` can bring it all the same, and `portal.patch` has three. Each is made for exactly what somebody asks for today, such as `^0.7.4`. Once they ask for something else, it does nothing any more: take it out then.

| Instead of | We take | Why nothing breaks |
|---|---|---|
| `@backstage/backend-openapi-utils` 0.7.4 | 0.8.0 | It is the same code without the tools for its tests. The server never used those, but they brought more than 50 packages into the image, one of them for FTP |
| `@backstage/catalog-model` 1.9.0, for the scorecards | 1.10.3, which nearly all others have | The scorecards use it to read and write the name of an entry, and that has not changed. The older one brings `zod` 3 |
| `zod` 3.25.76, for the two packages of OpenRiti's server that ask for exactly this one | 4.6.7 | They name it and never use it |

If something is `left` at the end, a part of OpenRiti or Backstage asks for it that works with nothing newer. Then it waits for their next version, and Security says whether the portal may wait too. Tell them in private which package it is, why it is still there, and whether the server or the pages use it. In public we write what is mended, and never what is open.

Pages of OpenRiti that we do not want: look first whether another page links to them. Its catalogue links to its page Create, and showed only an error when that one was switched off. So our page Create took its place.

## On GitHub

`npm run build` makes the portal together with everything else of this repository. That takes several minutes, so a pull request or a merge that changes nothing in this folder leaves it out (`build.ts`). Before a version is signed it is always made.

## Licences

Ours is MIT. OpenRiti's portal and its packages are under Apache-2.0, and so are the lines around our changes in `portal.patch`. The files that `openriti-words.mjs` changes say so in their first line. The licence files of all packages stay in the image.
