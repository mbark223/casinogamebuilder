# Casino kit library

An internal tool that holds one marketing kit per casino game and shows which ad formats each kit can support. This is phase 1 of the casino game ad builder: upload, catalog, game pages, kit download and readiness badges.

## Run it

Needs Node 22 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:3000. To try it before real provider kits arrive, run `npm run placeholder-kits` and upload the `placeholder-kits` folder it makes. Those kits are invented and labelled as placeholders everywhere.

`npm start` only listens on your own computer and asks for no password.

To host it, set `TEAM_PASSWORD` (12 characters or more) and run `npm run start:hosted`. Every page, file and download then needs that one shared password, and the app refuses to open without one. A sign-in lasts 30 days; changing the password signs everyone out. There are no separate accounts yet.

### On Google Cloud

`deploy/google-cloud/setup.sh` creates one small server with a 100 GB disk for the kits, weekly disk snapshots, HTTPS and the password check, all in one Google Cloud project. In Cloud Shell:

```
git clone https://github.com/mbark223/casinogamebuilder
bash casinogamebuilder/deploy/google-cloud/setup.sh <project-id> [web address you own]
```

On the server, `sudo kit-update` installs the newest version and `sudo kit-import listing.json games.json` loads kits.

### Data

Everything it stores goes in `./data` (set `DATA_DIR` to change that). Back up that folder to back up the library. Only one program can have a data folder open at a time.

## Kit format

```
provider/game-title/
  kit.json      { "title": "", "provider": "", "usageRights": "" }
  logo/         game logo, transparent
  key-art/      hero art and backgrounds
  symbols/      reel symbols, transparent
  reel/         reel frame and layout
  audio/        spin, win and theme sounds
  recordings/   pre-approved gameplay recordings
  other/        everything else: finished tiles, screenshots, promo videos, documents
```

- Upload one game, a provider folder, or a folder of providers. Without a `kit.json`, names come from the folders and can be corrected before uploading.
- Uploading a game again adds new files and replaces files with the same name.
- `"placeholder": true` in `kit.json` marks a test kit. Placeholder and real files cannot be mixed in one game.

## Brands

A brand page holds the logos, colors, disclaimers, example ads and offer rules for one casino. Load it from a folder with a `brand.json` and the files it names:

```
npm run import:brand -- <folder>
```

On the Google Cloud server, that is `sudo kit-brand <folder>`. Loading it again replaces the brand. Keep brand files out of this repository, which is public.

Each market in `brand.json` has an offer rule. With `"offer": "required"`, it needs at least one offer, and every offer carries its own terms. With `"offer": "never"`, offers are refused, and so are headlines with reward or offer wording. The checks are in `src/lib/brand.ts`.

## Motion clips (Higgsfield)

A game's Motion clips page animates one key art picture with a Higgsfield video model. It shows the price first, and nothing starts until someone accepts it. Clips are kept apart from the kit and never count as gameplay recordings.

| Setting | What it does |
| --- | --- |
| `HF_CREDENTIALS` | An API key as `key-id:key-secret`, from open.higgsfield.ai. The API has its own prepaid dollar balance; a Higgsfield plan's credits do not work there. |
| `HIGGSFIELD_KITS=placeholders` | Stops real kits from being sent to Higgsfield. Without it, the picture someone picks is sent when they accept the price. |
| `HIGGSFIELD_MAX_USD` | The most one clip may cost. The default is 5. |

Turn on "Exclude data from training" in the Higgsfield console settings. It is off by default, can take 10 business days, and does not cover art sent before it takes effect.

- On your own computer, put the settings in `.env.local`, which git ignores. On the Google Cloud server, the key is the optional secret `kit-higgsfield-key`, written as `ID:SECRET`, and the other two go in `/etc/kit-library.env`.
- `npm run higgsfield:example` makes one 5 second Seedance 2.5 clip with the official SDK, to check the key. It is billed.
- Models, movements and the rules added to every prompt are in `src/lib/motion.ts`. Once a day the page compares Higgsfield's catalog with the list there and names new video models. To add one, copy its input rules from its API reference page.
- What to follow when building motion ads and playables is in `docs/ad-craft.md`.

## Readiness rules

The rules are in `src/lib/readiness.ts`, with the numbers in `RULES`. They follow the spec, with these details filled in as proposals to tune against real kits:

- Logos and symbols count only if they are really transparent.
- `wild.png`, `wild@2x.png` and `wild.webp` count as one symbol, in whichever folder they are.
- Files in `other/` never count.
- Key art "survives the crop" for dynamic ads at 1200 × 1080 px or larger.
- Playables need a file marked as a background. Files or folders named `bg`, `bkg`, `background` or `backdrop` are marked automatically, and anyone can change it on the game page.
- PSDs and other source files are stored and downloaded, but do not count.

## Import a client's file share

Providers name their folders differently, so the importer sorts files into the kit folders by name (`src/lib/sort-kit.ts`), opens zips, and skips exact copies, certificates and help files. Stop the app first, then run:

```
npm run import:share -- --listing listing.json --map games.json
```

- `listing.json` holds `[{ "id", "path", "bytes", "url" }]`, one per shared file, with a working download link.
- `games.json` says which folders belong to which game, and which games to leave out: `{ "usageRights", "games": [{ "provider", "title", "from": [] }], "leaveOut": [{ "name", "why", "from": [] }] }`. A path can go into a zip, such as `"Week 1.zip/Lucky Fox"`.
- Add `--only "Game title"` to load one game first.
- It can be stopped and run again; finished files are not repeated. What it could not load is in `data/import-report.json`.

Keep both files out of this repo. They name clients' games and hold download links.

## How it is built

- Next.js and TypeScript. `src/lib` holds the logic and `src/app` the pages and routes.
- The database is PGlite, which is Postgres running inside the app. The SQL in `src/lib/library.ts` is ordinary Postgres, so it can move to a hosted database.
- Files go through the small `Storage` interface in `src/lib/storage.ts`. Hosting on Vercel would need object storage there, and direct uploads for large recordings.
- Games and kits have no link to an operator. Phase 2 adds operators in their own tables.

`npm test` runs the tests. The recording test needs `ffmpeg`.
