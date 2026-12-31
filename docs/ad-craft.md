# Ad craft: motion clips and playables

What the builder phases should follow. Checked 2026-12-31. Platform limits and model rankings change, so check them again before building on them. Brand and market rules live in the brand record, not here, and they win over this page.

## Motion from kit art

- Fix the still first. A wrong crop or a logo cut in half costs a full new clip.
- One movement per clip. State whether the camera is locked or moving, and what must not change.
- Try ideas on a cheap model at 720p. Pay for the best model only for the final.
- The offer, disclaimer, help line, logos and regulator badge are laid over the clip by the app as real text and images. Never ask a video model to draw them: it misspells and warps lettering.
- Never let a model show reels landing, a win, coins, money or a balance. Gameplay comes only from the provider's recordings.
- Clips are silent. Sound comes from the kit's audio.
- Generated clips often run slow. Try them 20 to 35 percent faster before making another.
- For a loop, use the same picture as the first and last frame.
- A person looks at every frame, with the original art beside it, before the clip is used.

## Playables

Limits below come from a published 2026 comparison, not from each network's own pages.

| Network | File | Largest size | Button call |
| --- | --- | --- | --- |
| Meta | one HTML file, or a zip | 2 MB HTML, 5 MB zip | `FbPlayableAd.onCTAClick()` |
| Google Ads | zip | 5 MB | `ExitApi.exit()` |
| AppLovin | one HTML file | 5 MB | `mraid.open()` |
| Unity | one HTML file | 5 MB | `mraid.open()` |
| TikTok | zip with `config.json` | 5 MB | `window.openAppStore()` |

- Build to the tightest case: one HTML file under 2 MB, everything inside it, nothing loaded from the internet. Swap only the button call per network.
- Silent until the first tap. No automatic jump to the store. Leave the network's close button clear.
- Work in portrait and landscape.
- Symbols, reel frame, background and sounds come from the kit. A short motion clip can sit behind the reels, if the size allows.

## Telling people AI was used

From a December 2026 summary of the rules. Have Caesars compliance confirm before the first AI clip runs.

- TikTok: switch on the AI-generated content setting for the ad.
- Google Ads: mark the asset as created or edited with AI.
- Meta: adds its own label when it detects AI.
- Pennsylvania has had an AI advertising notice law since December 21, 2026, and Caesars Palace Online is live there.
- No Canadian rules were checked.

Sources: [playable limits](https://segwise.ai/blog/playable-ad-specs-by-network-2026), [AI labels](https://www.digitalapplied.com/blog/ai-content-labeling-rules-advertisers-2026-reference), [Higgsfield API](https://docs.higgsfield.ai)
