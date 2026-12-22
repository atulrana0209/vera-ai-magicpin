# VeraAi 2.1 · magicpin challenge bot

VeraAi runs a Node.js HTTP service. It receives merchant, category, customer and trigger records from the judge. It returns proposed WhatsApp messages and handles replies. It makes no external API calls, sends no actual messages and uses no model key.

## Run the bot

1. Extract the ZIP and open the **VeraAi** folder containing `package.json` in VS Code or a terminal.
2. Install **Node.js 24 LTS** with npm. Python 3.10 or newer is only needed for the dataset generator and extended verification.
3. Run these commands from that folder.

```sh
npm ci
npm test
npm run lint
npm start
```

Leave the terminal open. Visit [health](http://localhost:3000/v1/healthz) and [metadata](http://localhost:3000/v1/metadata). A fresh server reports `status` as `ok` and zero loaded contexts. The root URL redirects to health. The challenge uses a JSON API, so there is no chat page.

## Try the five endpoints

In a second terminal, with a fresh local server running, use the following command on Windows.

```powershell
py -3 -X utf8 verify_vera.py --url http://127.0.0.1:3000 --smoke
```

On macOS or Linux use `python3` in place of `py -3`. The smoke test loads synthetic data, starts a research conversation, checks the repeat, accepts the offer and sends STOP. It refuses to write if records are already loaded. Use Ctrl+C in the server terminal and run `npm start` to clear test data.

| Method | Path | What to expect |
|---|---|---|
| GET | `/v1/healthz` | Health, uptime and four context counts |
| GET | `/v1/metadata` | Public team details and bot version |
| POST | `/v1/context` | Versioned JSON record and an acknowledgement |
| POST | `/v1/tick` | An array of 0 to 20 actions for supplied trigger IDs |
| POST | `/v1/reply` | A `send`, `wait` or `end` decision |

## Run the complete local check

The verifier starts private test instances. There is no need to run `npm start` first. It generates `expanded/` from the provided seed files if missing, warms up 255 records and runs the 30 generated cases. No Python packages or model keys are needed.

```powershell
py -3 -X utf8 verify_vera.py
```

```sh
python3 -X utf8 verify_vera.py
```

Use the command for your system. If the `python` command runs Python 3.10+, `npm run verify` also works. For a new local JSON report, append `--output my-run.json`. Use a fresh filename each time.

You can regenerate the dataset explicitly from the project folder with `python3 -X utf8 dataset/generate_dataset.py --seed-dir dataset --out expanded`. Windows users can substitute `py -3` for `python3`.

Once the generator has created `expanded/`, run `node tests/checkExpanded.js` for a separate check of all 100 generated triggers and their follow-ups.

The bot uses the judge’s simulated time. Replaying a 2026 trigger with a later date can correctly return no actions. A repeated tick also normally returns an empty list. [Read the actual results and five intentional skips](docs/VERIFICATION.md).

## Deploy and submit

1. Set `TEAM_NAME`, `TEAM_MEMBERS`, `CONTACT_EMAIL` and `BOT_SUBMITTED_AT` on the host. Use a comma-separated list of real participant names, a working email and an ISO UTC timestamp. These fields are public. Never add a phone number or secret to the metadata.
2. Deploy a **single, always-on web service** from the extracted source. The build command is `npm ci --omit=dev`, the start command is `npm start` and the health path is `/v1/healthz`. The server listens on the host's `PORT`.
3. Verify the two GET routes on your deployed service. Use the smoke test only on a fresh test service, then restart it before judging.
4. Enter your full name, email, phone number and **public HTTPS base URL** in the portal. LinkedIn is optional. A URL like `https://your-service.onrender.com` illustrates the format. Use your actual host address without `/v1` or any endpoint suffix.

**[Follow the Render deployment and submission guide](docs/DEPLOYMENT.md)** for exact settings, cost notes and final checks. The packaged source has no live submission URL. Test success cannot establish the organizer’s score.

## How the bot works

- [Request flow and file map](docs/ARCHITECTURE.md)
- [Message choice and guardrails](docs/DECISION_ENGINE.md)
- [Record replacement and data retention](docs/MEMORY_ENGINE.md)
- [Reply states](docs/STATE_MACHINE.md)
- [Challenge contract](challenge-testing-brief.md) and [original examples](examples/api-call-examples.md)

The API is intended for synthetic challenge data. Its challenge endpoints accept unauthenticated requests. An optional `POST /v1/teardown` clears in-memory state. See the deployment guide before exposing it.
