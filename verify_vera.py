"""Run from the Vera project root with Python 3.10+ after npm ci.
Default: fresh local Express instances with synthetic fixtures, no model required.
--url URL: two public GETs only. --url URL --smoke: also writes synthetic data.
--score openai or --score ollama: optional practice scoring via the supplied module.
"""
import argparse
import contextlib
import copy
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ROOT = Path.cwd()
DATA = ROOT / "expanded"
APRIL = "2026-04-26T10:15:00Z"
NOVEMBER = "2026-11-02T10:15:00Z"
SCOPES = {"category": "categories", "merchant": "merchants",
          "customer": "customers", "trigger": "triggers"}
ISSUES = []


def check(ok, label):
    print(("[PASS] " if ok else "[CHECK] ") + label, flush=True)
    if not ok:
        ISSUES.append(label)


def dataset():
    if not (DATA / "test_pairs.json").is_file():
        subprocess.run([sys.executable, "-X", "utf8", "dataset/generate_dataset.py",
                        "--seed-dir", "dataset", "--out", "expanded"], check=True)
    load = lambda p: json.loads(p.read_text(encoding="utf-8"))
    db = {scope: {p.stem: load(p) for p in sorted((DATA / folder).glob("*.json"))}
          for scope, folder in SCOPES.items()}
    pairs = load(DATA / "test_pairs.json")["pairs"]
    if [len(db[s]) for s in SCOPES] != [5, 50, 200, 100] or len(pairs) != 30:
        raise ValueError("Expected 5 categories, 50 merchants, 200 customers, 100 triggers and 30 pairs.")
    return db, pairs


@contextlib.contextmanager
def fresh_bot():
    # Use the real application factory, one OS-assigned loopback port per process.
    js = """const app = require('./app')();
const s = app.listen(0, '127.0.0.1', () => console.log('VERA_PORT=' + s.address().port));"""
    p = subprocess.Popen(["node", "-e", js], env=dict(os.environ, LOG_LEVEL="error"),
                         stdout=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    try:
        for line in p.stdout:
            if line.startswith("VERA_PORT="):
                yield Client("http://127.0.0.1:" + line.strip().split("=")[1])
                return
        raise RuntimeError("Could not start app.js. Check npm ci and the src folder.")
    finally:
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(timeout=4)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
        p.stdout.close()


class Client:
    def __init__(self, url):
        self.base = url.rstrip("/")
        self.next_request = 0

    def call(self, path, body=None, expected=200):
        time.sleep(max(0, self.next_request - time.monotonic()))
        self.next_request = time.monotonic() + 0.105
        req = Request(self.base + "/v1/" + path,
                      data=json.dumps(body).encode() if body is not None else None,
                      headers={"Content-Type": "application/json", "Accept": "application/json"})
        try:
            res = urlopen(req, timeout=30)
        except HTTPError as exc:
            res = exc
        with res:
            if res.status != expected:
                raise RuntimeError(f"{path} expected HTTP {expected}, received {res.status}")
            obj = json.loads(res.read().decode("utf-8"))
        if not isinstance(obj, dict):
            raise ValueError(f"{path} must return a JSON object")
        return obj

    def push(self, scope, key, payload, at=APRIL, version=1, expected=200):
        obj = self.call("context", dict(scope=scope, context_id=key, version=version,
                        payload=payload, delivered_at=at), expected)
        if expected == 200 and not (obj.get("accepted") is True and obj.get("ack_id") and obj.get("stored_at")):
            raise RuntimeError("Bad context acknowledgement for " + key)
        return obj

    def tick(self, tid, at=APRIL):
        obj = self.call("tick", dict(now=at, available_triggers=[tid]))
        actions = obj.get("actions")
        if not isinstance(actions, list) or len(actions) > 20:
            raise ValueError("Expected actions array of length 0 to 20")
        return actions

    def reply(self, action, text, turn=2):
        obj = self.call("reply", dict(conversation_id=action["conversation_id"],
                        merchant_id=action["merchant_id"], customer_id=None,
                        from_role="merchant", message=text, turn_number=turn,
                        received_at=f"2026-04-26T10:{15+turn:02d}:00Z"))
        if obj.get("action") not in ("send", "wait", "end") or not obj.get("rationale"):
            raise ValueError("Invalid /reply action or missing rationale")
        if obj["action"] == "send" and not (obj.get("body") and obj.get("cta")):
            raise ValueError("Incomplete send action")
        if obj["action"] == "wait" and not obj.get("wait_seconds"):
            raise ValueError("Missing wait_seconds")
        return obj


def check_gets(client):
    h = client.call("healthz")
    check(h.get("status") == "ok" and isinstance(h.get("uptime_seconds"), (int, float))
          and set(SCOPES).issubset(h.get("contexts_loaded", {})), "GET healthz and counts")
    meta = client.call("metadata")
    check(all(meta.get(k) for k in ["team_name", "team_members", "model", "approach",
                                    "contact_email", "version", "submitted_at"])
          and isinstance(meta.get("team_members"), list), "GET metadata fields")
    members = meta.get("team_members", [])
    if members in (["Your Name"], ["Alice", "Bob"]) or meta.get("contact_email") in ("your@email.com", "team@example.com"):
        print("[NOTE] Replace placeholder identity before public deployment.")
    print("Loaded contexts", h.get("contexts_loaded"))
    return h


def inputs(db, t):
    m = db["merchant"][t["merchant_id"]]
    c = db["customer"].get(t.get("customer_id"))
    return db["category"][m["category_slug"]], m, c


def stage(client, db, t, at=APRIL):
    cat, m, c = inputs(db, t)
    client.push("category", cat["slug"], cat, at)
    client.push("merchant", m["merchant_id"], m, at)
    if c:
        client.push("customer", c["customer_id"], c, at)
    client.push("trigger", t["id"], t, at)


def digest_flow(client, db, small):
    t = db["trigger"]["trg_001_research_digest_dentists"]
    if small:
        stage(client, db, t)
    else:
        client.push("trigger", t["id"], t)
    actions = client.tick(t["id"])
    check(len(actions) == 1, "Research trigger returns one message")
    if not actions:
        return
    action = actions[0]
    print("Opening message", action.get("body"))
    check(any(word in action.get("body", "").lower() for word in ("fluoride", "caries", "jida", "38%")),
          "Research message refers to the linked finding or source (English keyword check)")
    check(not client.tick(t["id"]), "Immediate repeat tick sends nothing")
    reply = client.reply(action, "Yes, please send the research summary.")
    print("Reply after acceptance", reply.get("action"), reply.get("body", ""))
    check(reply["action"] == "send" and any(s in reply["body"].lower()
          for s in ("fluoride", "caries", "jida", "38%")), "Reply delivers the finding (English keyword check)")
    stop = client.reply(action, "Stop messaging me.", 4)
    check(stop["action"] == "end", "STOP ends this conversation")


def run_base(db):
    with fresh_bot() as client:
        t = copy.deepcopy(db["trigger"]["trg_001_research_digest_dentists"])
        cat, m, _ = inputs(db, t)
        client.push("category", cat["slug"], cat)
        client.push("merchant", m["merchant_id"], m)
        changed = copy.deepcopy(cat)
        changed["digest"].append(dict(id="new_booking_study", kind="research",
            title="Evening appointment reminders and cancellations",
            source="Practice Bulletin, April 2026",
            summary="In the pilot, 27 of 120 patients used the evening rescheduling link."))
        client.push("category", cat["slug"], changed, version=2)
        t.update(id="probe_appointment_reminders", suppression_key="probe:booking:v2")
        t["payload"]["top_item_id"] = "new_booking_study"
        client.push("trigger", t["id"], t)
        actions = client.tick(t["id"])
        check(bool(actions) and any(s in actions[0].get("body", "").lower()
              for s in ("evening", "27", "120", "practice bulletin", "reschedul")),
              "New digest item in version 2 affects the opening (keyword check)")
    with fresh_bot() as client:
        check_gets(client)
        print("Pushing 255 warmup records at up to 10 requests per second...", flush=True)
        for scope in ("category", "merchant", "customer"):
            for key, payload in db[scope].items():
                client.push(scope, key, payload)
        counts = client.call("healthz").get("contexts_loaded", {})
        check(counts == {"category": 5, "merchant": 50, "customer": 200, "trigger": 0},
              "Warmup counts " + str(counts))
        key = "m_002_bharat_dentist_mumbai"
        m = db["merchant"][key]
        client.push("merchant", key, m)
        changed = copy.deepcopy(m)
        changed["performance"]["calls"] = 17
        client.push("merchant", key, changed, version=2)
        old = client.push("merchant", key, m, expected=409)
        check(old.get("reason") == "stale_version" and old.get("current_version") == 2
              and client.call("healthz")["contexts_loaded"] == counts,
              "Duplicate and upgrade acknowledged, stale version rejected and counts unchanged")
        digest_flow(client, db, False)
        dip = db["trigger"]["trg_004_perf_dip_bharat"]
        client.push("trigger", dip["id"], dip)
        check(not client.tick(dip["id"], "2026-05-11T10:15:00Z"), "Newly presented expired trigger sends nothing")
    with fresh_bot() as client:
        t = db["trigger"]["trg_011_review_theme_late_delivery"]
        stage(client, db, t)
        actions = client.tick(t["id"])
        check(len(actions) == 1, "Late-delivery review initiates a conversation")
        if actions:
            print("Review message", actions[0].get("body"))
            check(any(s in actions[0].get("body", "").lower() for s in ("late", "delay", "delivery")),
                  "Review discusses late delivery (English keyword check)")
            seq = []
            for turn in (2, 3, 4, 5):
                res = client.reply(actions[0], "Thank you for contacting us! Our team will respond shortly.", turn)
                seq.append(res["action"])
                if res["action"] == "end":
                    break
            check(seq[-1] == "end" and len(seq) <= 3 and "send" not in seq, "Canned replies stop by third repeat " + str(seq))
    with fresh_bot() as client:
        t = db["trigger"]["trg_003_recall_due_priya"]
        cat, m, c = inputs(db, t)
        client.push("category", cat["slug"], cat, NOVEMBER)
        client.push("merchant", m["merchant_id"], m, NOVEMBER)
        no = copy.deepcopy(c)
        no["consent"]["scope"] = []
        no["preferences"]["reminder_opt_in"] = False
        client.push("customer", c["customer_id"], no, NOVEMBER)
        client.push("trigger", t["id"], t, NOVEMBER)
        check(not client.tick(t["id"], NOVEMBER), "No recall on withdrawn consent")


def run_pairs(db, pairs):
    rows = []
    for pair in pairs:
        t = db["trigger"][pair["trigger_id"]]
        at = NOVEMBER if t["payload"].get("due_date", "").startswith("2026-11") else APRIL
        with fresh_bot() as client:
            stage(client, db, t, at)
            acts = client.tick(t["id"], at)
            repeats = client.tick(t["id"], at)
        expected = "merchant_on_behalf" if t["scope"] == "customer" else "vera"
        a = acts[0] if acts else {}
        flags = []
        if not acts:
            flags.append("skipped, review consent and available facts")
        if len(acts) > 1:
            flags.append("multiple actions")
        if acts and (a.get("send_as") != expected or a.get("customer_id") != t.get("customer_id")
                     or a.get("merchant_id") != t["merchant_id"] or a.get("trigger_id") != t["id"]):
            flags.append("recipient or trigger mismatch")
        if acts and (not all(a.get(k) for k in ("body", "conversation_id", "template_name",
                                           "rationale", "suppression_key"))
                     or "customer_id" not in a or not isinstance(a.get("template_params"), list)
                     or a.get("cta") not in ("open_ended", "binary", "none")):
            flags.append("incomplete action")
        if repeats:
            flags.append("repeat sent")
        print(pair["test_id"], t["kind"], a.get("send_as", "skip"), " / ".join(flags), flush=True)
        rows.append(dict(test_id=pair["test_id"], trigger_id=t["id"], kind=t["kind"],
                         scope=t["scope"], now=at, flags=flags, action=a, repeated=bool(repeats)))
    n = sum(bool(r["action"]) for r in rows)
    print(f"Messages returned for {n}/{len(rows)} pairs. A justified skip can be correct.")
    check(n > 0, "At least one message returned")
    for r in rows:
        t = db["trigger"][r["trigger_id"]]
        body = r["action"].get("body", "").lower()
        if t["payload"].get("festival") and body:
            check(t["payload"]["festival"].lower() in body, "Named festival mentioned for " + r["test_id"])
        if t["kind"] == "recall_due" and t["payload"].get("available_slots"):
            check(r["action"].get("send_as") == "merchant_on_behalf",
                  "Consented recall addressed to the customer for " + r["test_id"])
    for flag in ("recipient or trigger mismatch", "repeat sent", "multiple actions", "incomplete action"):
        num = sum(flag in row["flags"] for row in rows)
        check(num == 0, f"{flag} found on {num} pairs")
    return rows


def score_messages(db, rows, provider, model):
    # Reuse the challenge's own message scorer, with all 30 generated contexts available.
    # Never let fallback "count the numbers" scores become alleged model scores.
    sys.path.insert(0, str(ROOT))
    import judge_simulator as js
    active = [r for r in rows if r["action"]]
    if not active:
        raise ValueError("No messages to evaluate.")
    print(f"Practice scoring uses up to {len(active)} calls to {provider}.")
    if provider == "openai":
        if not sys.stdin.isatty():
            raise ValueError("Run interactively to enter your key privately.")
        key = getpass.getpass("OpenAI key for paid practice calls, or Enter to cancel: ").strip()
        if not key:
            raise ValueError("Practice scoring cancelled.")
        llm = js.OpenAIProvider(key, model)
    else:
        llm = js.OllamaProvider(model)
    judge = js.JudgeSimulator(llm)
    for scope, folder in SCOPES.items():
        setattr(judge.dataset, folder, db[scope])
    judge.scorer = js.LLMScorer(llm, judge.dataset)
    print("Using", llm.name())
    for row in active:
        t = db["trigger"][row["trigger_id"]]
        cat, m, c = inputs(db, t)
        score = judge.scorer.score(row["action"], cat, m, t, c)
        if score.specificity_reason.startswith("Fallback:") or score.category_fit_reason == "Could not evaluate":
            raise ValueError("The model call failed or returned invalid JSON. No reliable aggregate.")
        judge.all_scores.append(score)
        print(row["test_id"], str(score.total) + "/50", score.hint)
    print("Practice only. The average covers returned actions only. Skips and replies are outside that average.")
    judge._final_summary()


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url", help="Your running base URL, without /v1. GET requests only by default.")
    p.add_argument("--smoke", action="store_true", help="With --url only. Adds synthetic POSTs to a fresh test bot.")
    p.add_argument("--score", choices=["openai", "ollama"], help="Optional LLM practice. OpenAI calls cost money.")
    p.add_argument("--model", default="", help="Model name, default gpt-4o-mini or llama3 as in the simulator.")
    p.add_argument("--output", type=Path, help="Optional local .json file with all generated message bodies.")
    args = p.parse_args()
    if args.url:
        u = urlsplit(args.url)
        if u.scheme not in ("http", "https") or not u.hostname or u.path.strip("/") or u.query or u.fragment or u.username:
            p.error("Use a plain base URL, such as http://localhost:3000")
        if args.score or args.output:
            p.error("Use --score and --output in local mode only.")
        client = Client(args.url)
        h = check_gets(client)
        if args.smoke:
            if any(h.get("contexts_loaded", {}).values()):
                raise ValueError("Use a fresh test service with no existing judge data for --smoke.")
            db, _ = dataset()
            digest_flow(client, db, True)
            print("The smoke test added sample data. Restart your in-memory test bot before judging.")
    else:
        if args.smoke:
            p.error("Use --smoke with --url, or omit both options for local testing.")
        if not (ROOT / "app.js").is_file() or not (ROOT / "src").is_dir():
            p.error("Run from the project folder containing app.js and src/.")
        if args.output and (args.output.suffix.lower() != ".json" or args.output.exists()):
            p.error("Choose a new .json output filename so existing files are safe.")
        db, pairs = dataset()
        run_base(db)
        rows = run_pairs(db, pairs)
        if args.output:
            with args.output.open("x", encoding="utf-8") as f:
                json.dump(rows, f, ensure_ascii=False, indent=2)
            print("Saved synthetic outputs in", args.output)
        if args.score:
            score_messages(db, rows, args.score, args.model)
    print("Diagnostics requiring review", len(ISSUES))
    print("These functional checks do not establish the official challenge score.")
    return 1 if ISSUES else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, KeyError, subprocess.CalledProcessError) as error:
        print("Could not finish the check.", error, file=sys.stderr)
        sys.exit(2)
