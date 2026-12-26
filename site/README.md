# Team site

The presentation site at https://youknow.markets. It is one static page without a build step. The product itself is in [`app/`](../app).

A push to `main` that changes this folder publishes it to Cloudflare: see [`site.yml`](../.github/workflows/site.yml).
If a publish fails, the previous version stays online.

| File | What it is |
| --- | --- |
| `index.html` | The whole page: markup, styles and scripts |
| `earnings.json` | The number shown on the page and in the phone widgets. While `note` contains "test", it is labeled as a test value |
| `llms.txt`, `market.json` | The market rules for AI agents |
| `video/`, `music/`, `team/` | Media. To replace a file, keep its name |
| `worker.js` | Serves video and music in parts, which Safari needs |
| `.assetsignore` | Files that are not served publicly |

Run it locally with `npx wrangler@4.177.0 dev` in this folder.

## Credits

- Music: "Orbiting in Silence" from [Open Lo-Fi](https://github.com/btahir/open-lofi) by btahir, CC0 1.0.
- The page, the video, its voice and the music were made with AI tools.
- The photos in `team/` show team members and are not covered by the repository license.
