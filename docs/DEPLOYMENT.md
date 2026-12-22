# Deploy and submit VeraAi

## 1. Prepare the repository

Extract the archive. Start in the directory with `package.json`, `package-lock.json`, `app.js`, `server.js` and `src/`. Run `npm ci` and `npm test`. Use [the local verification commands](../README.md) before deploying.

For a new GitHub repository, use GitHub Desktop to add the extracted VeraAi folder as a local repository, create a repository there if prompted, then publish it privately. Alternatively, create an empty private GitHub repository and use these commands, replacing YOUR_ACCOUNT and YOUR_REPOSITORY.

```sh
git init
git add .
git status --short
git commit -m "Prepare VeraAi challenge service"
git branch -M main
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
git push -u origin main
```

Review the staged files before committing. Keep `.env`, tokens, `node_modules/`, logs and personal information out of Git. Check that `src/` and the lockfile are present. Upload the extracted files so the hosting service can see the code.

## 2. Create a Render Web Service

Sign in to Render, select **New → Web Service**, authorize your repository and choose its branch. Use a web service with a Node runtime. A static site cannot run the POST endpoints.

| Setting | Value |
|---|---|
| Root directory | Leave blank when `package.json` is at the repository root. Use `VeraAi` if it is in that subfolder. |
| Runtime | Node |
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` |
| Health check | `/v1/healthz` |
| Instances | 1 |
| Auto deploy | Disable during evaluation |
| Service plan | Choose a plan that stays awake throughout judging. Check pricing first. |

The supplied `render.yaml` is an alternative for a Blueprint deployment. It selects Render's **paid Starter plan**. Review the price before creating a service. A sleeping host can miss the judge's 30-second timeout. Using the manual settings above lets you choose the plan yourself.

## 3. Set environment variables on the host

| Name | Value |
|---|---|
| `NODE_VERSION` | `24` |
| `NODE_ENV` | `production` |
| `LOG_LEVEL` | `warn` |
| `TEAM_NAME` | Your team name or your own name |
| `TEAM_MEMBERS` | Full participant names separated by commas |
| `CONTACT_EMAIL` | A working contact email that can be displayed publicly |
| `BOT_SUBMITTED_AT` | Your actual UTC submission time in ISO 8601 format |
| `RATE_LIMIT_MAX` | `900` |
| `RATE_LIMIT_WINDOW_MS` | `60000` |
| `TRUST_PROXY_HOPS` | `1` for one trusted reverse proxy. Use `0` for direct local connections. |

Let Render assign `PORT`. The server binds to `0.0.0.0`. To obtain a UTC timestamp near submission, run `node -p "new Date().toISOString()"`. Without a configured value the timestamp defaults to process startup. The bot has no paid API dependency.

For local configuration only, copy `.env.example` to `.env` and edit your copy. On Windows PowerShell use `Copy-Item .env.example .env`. On macOS or Linux use `cp .env.example .env`. Skip this copy if you already have a local configuration.

For Docker hosts, the included Dockerfile installs production dependencies and runs as a non-root user. Test locally using `docker compose up --build vera-bot` with modern Docker Compose. A private proxy CA can be supplied to BuildKit as an optional `proxy_ca` secret. Normal public registries require no extra certificate. Railway settings are in `railway.json`.

## 4. Check the public service

Deploy and copy the HTTPS address shown by your host. Verify both GET routes from a browser where you are signed out or use the read-only check below. Replace the example host.

```sh
python3 -X utf8 verify_vera.py --url https://YOUR-SERVICE.onrender.com
```

Windows users can substitute `py -3` for `python3`. Confirm `status` is `ok` and `/v1/metadata` has your details. The verifier prints a note if the default identity remains. Never put phone numbers or passwords in public metadata.

For a complete check on a **fresh service before submission**, repeat the command with `--smoke`. It writes test records, including an opt-out. Restart the service from the hosting dashboard afterwards. Check that all context counts are zero. The judge supplies its own dataset. Avoid restarting, scaling, running smoke tests or redeploying during the judging window.

## 5. Submit the form

Fill in your real full name, email and phone. Paste just the HTTPS origin into **Submission URL**. For example, the origin for `https://YOUR-SERVICE.onrender.com/v1/healthz` is `https://YOUR-SERVICE.onrender.com`. LinkedIn is optional. Submit once the fields validate. Keep the service online until the evaluation ends.

## Privacy and cleanup

Run a dedicated challenge instance with synthetic data only. Required endpoints are public. The optional `POST /v1/teardown` clears the instance. With the default configuration, anyone who can reach it can clear the state. This permits the organizer’s anonymous cleanup request. Setting `TEARDOWN_TOKEN` requires an `Authorization: Bearer <token>` header for teardown, which would block anonymous cleanup. Check compatibility before enabling it. No other route uses this token.

The in-memory session also clears after 90 minutes without successful context ingestion or valid tick/reply requests. Health checks do not extend that timer. Once judging ends, stop the service if you no longer need it and check for ongoing hosting charges.
