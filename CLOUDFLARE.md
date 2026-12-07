# Cloudflare Pages

Cloudflare Pages serves the HTML, CSS, JavaScript, and images. Pages Functions handle `/api/schedule` and `/api/contact`. Use `server.py` for the regular local Python preview.

## Deploy from GitHub

1. In Cloudflare, open **Workers & Pages**, choose **Create**, then continue to **Pages** and import `jroerlemans/bandits-website`.
2. Select `master` as the production branch and leave the root directory at the repository root. Choose **None** for the framework preset.
3. Use `python3 build_pages.py` as the build command and `.pages-dist` as the build output directory. The script packages the public files and preserves the clean navigation URLs. Cloudflare compiles the root `functions` directory separately.
4. In the project's **Settings → Variables and Secrets**, add `BANDITS_CONTACT_FROM` with a sender on a verified Resend domain, `BANDITS_CONTACT_TO` with the inbox for submissions, and `RESEND_API_KEY` as a secret. Set these for production and for any preview environment where the form should send mail. Deploy after saving the settings.

Commit the site's public images along with the code so Git-connected builds can include them. Keep mail credentials out of Git.

## Preview the Pages runtime locally

```powershell
py -3 .\build_pages.py
npx wrangler pages dev .pages-dist --compatibility-date 2026-12-07
```

Open `http://localhost:8788/`. Test email delivery from a Pages preview deployment with the preview mail values configured in Cloudflare. The form reports success after Resend accepts the message. Keep local secrets outside this checkout because `server.py` serves files from the repository root.

## Schedule behavior

Edit `json/tournaments.json` to add or change a Leaguepedia source, then deploy the change. The first schedule request starts a background refresh, and later requests refresh the data after five minutes. If a tournament query fails, the function serves its last successful results from the Cloudflare data center's cache if available and retries on a request after one minute. Opponent logo URLs come from Leaguepedia and the browser loads those images directly. The homepage still formats match times in the visitor's time zone.
