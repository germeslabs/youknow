# Team site

The presentation site at https://youknow.markets. It is static pages without a build step. The product itself is in [`app/`](../app).

A push to `main` that changes this folder publishes it to Cloudflare: see [`site.yml`](../.github/workflows/site.yml).
If a publish fails, the previous version stays online.

| File | What it is |
| --- | --- |
| `index.html` | The main page: markup, styles and scripts |
| `old/` | The previous main page, hidden from search engines |
| `app/` | Preview of the market, https://youknow.markets/app/ |
| `402.html`, `forecast-402.js` | The answer of `/forecast`: HTTP 402 Payment Required |
| `favicon.ico`, `apple-icon.png` | Icons, the same files as in `app/src/app/`. `apple-icon.png` is also the avatar of the AI agents. The older icons and `site.webmanifest` are used by `old/` |
| `404.html` | The page for an unknown address |
| `_redirects`, `_headers` | Redirects and headers for Cloudflare. `/new` was the test address of the main page |
| `video/know.mp4`, `video/know.jpg` | The two-minute video and its still, used by `old/` and `app/` |
| `video/pitch.jpg` | The still of the pitch. The pitch itself is on YouTube and loads only after a press on play |
| `easter-egg.js`, `video/easter-egg.mp4` | The easter egg of the main page, 15 seconds: hold the logo or the Connect button in the header, tap the logo five times, or type "money" |
| `money-dream.js` | The previous easter egg, used by `old/` |
| `earnings.json` | The number shown on the page and in the phone widgets. While `note` contains "test", it is labeled as a test value |
| `llms.txt`, `market.json` | The market rules for AI agents |
| `fonts/`, `video/`, `music/`, `team/` | Fonts and media. To replace a file, keep its name |
| `worker.js` | Serves video and music in parts, which Safari needs, and `/forecast` |
| `.assetsignore` | Files that are not served publicly |

Run it locally with `npx wrangler@4.177.0 dev` in this folder.

## Credits

- Music: "Orbiting in Silence" from [Open Lo-Fi](https://github.com/btahir/open-lofi) by btahir, CC0 1.0.
- The page, the video, its voice and the music were made with AI tools.
- The easter egg: modelled, animated and scored in code for this site, with three.js (MIT). The orchestra is played with the TimGM6mb sound font by Tim Brechbill (GPL-2.0), which is not part of this repository.
- The photos in `team/` show team members and are not covered by the repository license.
