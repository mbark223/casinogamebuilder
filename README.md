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

## Ads by partner

The Ads page lists every finished ad for a partner, by campaign, with filters for game, market and format. A game's page shows its ads too. The partner is the brand with the same slug, so load the brand first.

```
npm run import:ads -- my-casino https://next.frame.io/share/<share>/<folder> --fixes fixes.json
```

It opens the share in Chrome as any visitor would, reads each ad's game, market and format from its folder and file names, and saves a small still and clip in `data/ads/<partner>/`. The full files stay in Frame.io, and each ad links there. Run it again to pick up new ads. Several folder links can be given at once. Files in a folder with "playable" in its name count as playables.

`fixes.json` is optional and corrects what names get wrong. Keep it, like the ads, out of this repository:

```json
{
  "campaigns": { "Folder name": { "games": ["Fox Run"], "market": "on" } },
  "files": [{ "match": "Folder/US/.*1200x628", "warning": "Shown on the ad" }, { "match": "Screenshot", "skip": true }],
  "games": { "Short name": ["Full name"] }
}
```

## Build ads

**Build ads** makes statics, videos, UGC and playables for one partner, game and market, from the game's kit and the partner's brand files.

1. On **Where games are live**, tick the places where the partner carries each game. The boxes in the first row and column tick or clear a whole place, a whole game or everything, with an undo. Nothing is ticked at first, and nothing can be built until it is.
2. On **Build ads**, a table shows what each live game can make and what its kit still needs. Pick the partner and game there or from the list, then the format, the market, the offer or headline, pictures from the kit, and sizes.
3. Each ad is checked. One with a problem is held back with the reason, and can't be approved or downloaded. The rest wait for someone to approve them; approved ads can be downloaded and show on the game's page. **Reuse** opens an earlier ad's inputs again, for an offer swap.

What is checked (`src/lib/ad-rules.ts`): the game is live everywhere the ad runs; US headlines have an offer, and new terms name the age limit, the help line and each state, and are about the same kind of offer as the headline; markets with `"offer": "never"` have no offer or reward wording; the dates make sense; and, from the finished picture, that the full disclaimer, help line, regulator logo and both logos are on it, large enough and clear of the area an app covers. The rules run again on approval and on download. They do not replace the partner's own review.

The formats. One that the kit is not ready for is greyed out with what is missing.

- **Static:** five sizes. `src/lib/compose.ts` draws them.
- **Video:** needs only a transparent logo and a recording of 10 seconds or more; without key art, a blurred frame of the recording is the background. It is a stretch of a gameplay recording from the kit, in one of two structures, "Offer first" (12 seconds) or "Game first" (7 seconds). `src/lib/film.ts` draws every frame, with the disclaimer on all of them, then opens the finished file again to check that it never changes. `src/lib/moment.ts` picks where the recording starts, for UGC too, and people can change it: it looks for reels moving inside a frame that stays put, and away from title cards, fades and long win counters. It runs on this computer, reads at most the first three minutes, and keeps each pick. It can't read, so it doesn't notice another casino's name. Videos are made one at a time in the background. ffmpeg comes with `npm install`; set `FFMPEG_PATH` to use another copy.
- **UGC:** a creator's clip with the game cut in and an end card. The clip is either made with AI or uploaded, and is kept in `data/creators`. Removing a clip blocks the ads made with it.
  - *Made with AI* (`src/lib/ai-creators.ts`): someone picks an age, place and manner and writes the words; fal makes a person who doesn't exist saying them. It needs `FAL_KEY` (see Motion clips), sends no kit art, and keeps to the spending limits on the server, `FAL_MAX_USD` and `FAL_MONTH_USD`. The page shows no price. The rules in `src/lib/persona.ts` run before anything is paid for: nobody under 30, no real people, no claim to have played or won (a made-up customer's story is a fake testimonial under 16 CFR 465), and no offer wording where offers are never allowed. The finished clip's speech is written down by a second model and checked again against the market and the headline. The ad itself does not say that the person is AI-generated. The app reminds people to switch on the ad platform's own AI label, which TikTok's ad policy asks for; New York law asks for a disclosure in the ad.
  - *Uploaded:* whoever uploads it confirms that the creator is 21 or older and has agreed. The app doesn't check what an uploaded creator says, so someone has to listen before approving.
- **Playable:** one page with three spins set in advance and an end card, made by `src/lib/playable.ts`. It shows no win amounts, and prints the disclaimer and a line saying that gameplay is simulated throughout. The kit needs a reel frame with see-through openings. After approval it downloads as the file each network takes: one page for ironSource, Unity, AppLovin, Moloco and Meta, or a zip for Snapchat. The first three and Snapchat need the store links. Test each file in the network's own preview tool before launch.

`src/lib/compose.ts` also draws the text, disclaimer and phone for videos. Text is set in Montserrat and Barlow Condensed, which are free to use, unless `data/fonts/<partner>/` holds the partner's licensed fonts as `head`, `text`, `bold` and `help` (`.otf`, `.ttf` or `.woff2`); restart the app after adding them. Approval is a button for anyone signed in, since there are no separate accounts yet.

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

## Motion clips (fal)

A game's Motion clips page animates one key art picture with a video model on [fal](https://fal.ai). It shows the price first, and nothing starts until someone accepts it. Clips are kept apart from the kit and never count as gameplay recordings.

| Setting | What it does |
| --- | --- |
| `FAL_KEY` | An API key from fal.ai/dashboard/keys. The "API" type is enough. Clips are paid from that fal account's credits. |
| `PAID_PASSWORD` | Online only: a second password, 8 characters or more and not the team password, asked for before every paid clip. Without it, paid clips are off online. |
| `FAL_KITS=placeholders` | Stops real kits from being sent to fal. Without it, the picture someone picks is sent when they accept the price. |
| `FAL_MAX_USD` | The most one clip may cost. The default is 5. |
| `FAL_MONTH_USD` | The most all paid clips, motion clips and AI creators together, may cost in a calendar month, New York time. No limit unless it is set. Counted from fal's price for each clip; a clip that fails after it started still counts. |

- On your own computer, put the settings in `.env.local`, which git ignores. On the Google Cloud server, the key is the optional secret `kit-fal-key`, the second password is `kit-paid-password`, and the others go in `/etc/kit-library.env`.
- `npm run fal:example` makes one 5 second Seedance 2.5 clip, to check the key. It is billed.
- fal deletes the picture after a day and its copy of the clip after a week. The app saves the clip when someone has the page open. fal's API terms say it does not train on client content, except with models marked "Pending Enterprise Ready". The models here were all marked ready in December 2026.
- Models, movements and the rules added to every prompt are in `src/lib/motion.ts`. Once a day the page asks fal for newer video models and names them. To add one, copy its input rules from its API page on fal.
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

When the sorting rules improve, `npm run refile` lists the files under "other" that now count as logos or recordings. Add `-- --apply` to move them; it prints the command that puts them back. Look at the files before you move them: a name can promise gameplay and show an ad. `--skip <pattern>` leaves some where they are.

Keep both files out of this repo. They name clients' games and hold download links.

## How it is built

- Next.js and TypeScript. `src/lib` holds the logic and `src/app` the pages and routes.
- The database is PGlite, which is Postgres running inside the app. The SQL in `src/lib/library.ts` is ordinary Postgres, so it can move to a hosted database.
- Files go through the small `Storage` interface in `src/lib/storage.ts`. Hosting on Vercel would need object storage there, and direct uploads for large recordings.
- Games and kits have no link to an operator. Phase 2 adds operators in their own tables.

`npm test` runs the tests. The recording test needs `ffmpeg`.
