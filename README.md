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

The app only listens on your own computer. **It has no sign-in**, so add one before hosting it anywhere others can reach.

Everything it stores goes in `./data` (set `DATA_DIR` to change that). Back up that folder to back up the library. Run only one copy of the app per data folder.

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
```

- Upload one game, a provider folder, or a folder of providers. Without a `kit.json`, names come from the folders and can be corrected before uploading.
- Uploading a game again adds new files and replaces files with the same name.
- `"placeholder": true` in `kit.json` marks a test kit. Placeholder and real files cannot be mixed in one game.

## Readiness rules

The rules are in `src/lib/readiness.ts`, with the numbers in `RULES`. They follow the spec, with these details filled in as proposals to tune against real kits:

- Logos and symbols count only if they are really transparent.
- `wild.png`, `wild@2x.png` and `wild.webp` count as one symbol.
- Key art "survives the crop" for dynamic ads at 1200 × 1080 px or larger.
- Playables need a file marked as a background. Files named `bg`, `background` or `backdrop` are marked automatically, and anyone can change it on the game page.
- PSDs and other source files are stored and downloaded, but do not count.

## How it is built

- Next.js and TypeScript. `src/lib` holds the logic and `src/app` the pages and routes.
- The database is PGlite, which is Postgres running inside the app. The SQL in `src/lib/library.ts` is ordinary Postgres, so it can move to a hosted database.
- Files go through the small `Storage` interface in `src/lib/storage.ts`. Hosting on Vercel would need object storage there, and direct uploads for large recordings.
- Games and kits have no link to an operator. Phase 2 adds operators in their own tables.

`npm test` runs the tests. The recording test needs `ffmpeg`.
