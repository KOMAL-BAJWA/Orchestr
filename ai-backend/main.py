from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from dotenv import load_dotenv
from database import get_db
import os, json, csv, io, hashlib

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

client = OpenAI(
    base_url="https://openrouter.ai/api/v1",
    api_key=os.getenv("OPENROUTER_API_KEY"),
)

def call_llm(prompt: str, fallback: str) -> str:
    try:
        response = client.chat.completions.create(
            model="openai/gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}]
        )
        return response.choices[0].message.content
    except Exception:
        return fallback

# ═══════════════════════════════════════════════════════════
# AUTH
# ═══════════════════════════════════════════════════════════

@app.get("/")
def home():
    return {"message": "EventFlow backend is running"}

@app.post("/auth/login")
def login(data: dict):
    email = data.get("email", "").strip().lower()
    password = data.get("password", "")
    password_hash = hashlib.sha256(password.encode()).hexdigest()
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM organizers WHERE email = ? AND password_hash = ?",
        (email, password_hash)
    )
    org = cursor.fetchone()
    conn.close()
    if not org:
        return {"success": False, "error": "Invalid email or password"}
    org = dict(org)
    return {
        "success": True,
        "organizer": {
            "id": org["id"],
            "name": org["name"],
            "email": org["email"],
        }
    }

@app.post("/auth/register")
def register(data: dict):
    name = data.get("name", "").strip()
    email = data.get("email", "").strip().lower()
    password = data.get("password", "")
    if not name or not email or not password:
        return {"success": False, "error": "All fields required"}
    password_hash = hashlib.sha256(password.encode()).hexdigest()
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "INSERT INTO organizers (name, email, password_hash) VALUES (?, ?, ?)",
            (name, email, password_hash)
        )
        org_id = cursor.lastrowid
        conn.commit()
        conn.close()
        return {"success": True, "organizer": {"id": org_id, "name": name, "email": email}}
    except Exception as e:
        conn.close()
        return {"success": False, "error": "Email already registered"}

# ═══════════════════════════════════════════════════════════
# EVENTS
# ═══════════════════════════════════════════════════════════

@app.get("/events")
def get_events(organizer_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT e.*,
            (SELECT COUNT(*) FROM participants WHERE event_id = e.id) as participant_count,
            (SELECT COUNT(*) FROM teams WHERE event_id = e.id) as team_count
        FROM events e
        WHERE e.organizer_id = ?
        ORDER BY e.created_at DESC
    """, (organizer_id,))
    events = []
    for row in cursor.fetchall():
        e = dict(row)
        try:
            e["config"] = json.loads(e["config"] or "{}")
        except:
            e["config"] = {}
        events.append(e)
    conn.close()
    return {"events": events}

@app.post("/events")
def create_event(data: dict):
    organizer_id = data.get("organizer_id")
    config = data.get("config", {})
    name = config.get("event_name", "Untitled Event")
    event_type = config.get("event_type", "hackathon")
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO events (organizer_id, name, event_type, config) VALUES (?, ?, ?, ?)",
        (organizer_id, name, event_type, json.dumps(config))
    )
    event_id = cursor.lastrowid
    cursor.execute(
        "INSERT INTO activity_log (event_id, action, details) VALUES (?, ?, ?)",
        (event_id, "event_created", f"Event '{name}' created")
    )
    conn.commit()
    conn.close()
    return {"success": True, "event_id": event_id, "name": name}

@app.put("/events/{event_id}")
def update_event(event_id: int, data: dict):
    config = data.get("config", {})
    name = config.get("event_name", "Untitled Event")
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE events SET config = ?, name = ? WHERE id = ?",
        (json.dumps(config), name, event_id)
    )
    conn.commit()
    conn.close()
    return {"success": True}

@app.delete("/events/{event_id}")
def delete_event(event_id: int):
    conn = get_db()
    cursor = conn.cursor()
    for table in ["scores", "team_members", "teams", "participants", "activity_log", "ai_responses"]:
        cursor.execute(f"DELETE FROM {table} WHERE event_id = ?", (event_id,))
    cursor.execute("DELETE FROM events WHERE id = ?", (event_id,))
    conn.commit()
    conn.close()
    return {"success": True}

# ═══════════════════════════════════════════════════════════
# AI
# ═══════════════════════════════════════════════════════════

@app.post("/generate-rationale")
def generate_rationale(team: dict):
    members = team.get("members", [])
    event_id = team.get("event_id", 1)
    members_text = "\n".join([f"- {m['name']}: {m['skill']}" for m in members])
    members_signature = "_".join(sorted([m["name"] for m in members]))
    cache_key = f"rationale_{members_signature}"
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT content FROM ai_responses WHERE response_type = ? AND details = ? AND event_id = ?",
        ("rationale", cache_key, event_id)
    )
    cached = cursor.fetchone()
    if cached:
        conn.close()
        return {"rationale": cached["content"], "cached": True}
    prompt = f"""Write a 2-3 sentence rationale explaining why this team is strong. Be specific about skills.
Team members:\n{members_text}\nReturn only the rationale."""
    result = call_llm(prompt, "This team brings complementary skills that cover the full stack.")
    cursor.execute(
        "INSERT INTO ai_responses (event_id, response_type, content, details) VALUES (?, ?, ?, ?)",
        (event_id, "rationale", result, cache_key)
    )
    conn.commit()
    conn.close()
    return {"rationale": result, "cached": False}

@app.post("/draft-email")
def draft_email(data: dict):
    stage = data.get("stage", "")
    team_name = data.get("team_name", "")
    participant_name = data.get("participant_name", "")
    event_id = data.get("event_id", 1)
    cache_key = f"email_{stage}_{team_name}_{participant_name}"
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT content FROM ai_responses WHERE response_type = ? AND details = ? AND event_id = ?",
        ("email", cache_key, event_id)
    )
    cached = cursor.fetchone()
    if cached:
        conn.close()
        return {"email": cached["content"], "cached": True}
    prompt = f"""Draft a warm 3-4 sentence email for stage: {stage}, team: {team_name}, participant: {participant_name}. Return only the email body."""
    result = call_llm(prompt, f"Hi {participant_name}, here's an update about {team_name}.")
    cursor.execute(
        "INSERT INTO ai_responses (event_id, response_type, content, details) VALUES (?, ?, ?, ?)",
        (event_id, "email", result, cache_key)
    )
    conn.commit()
    conn.close()
    return {"email": result, "cached": False}

@app.post("/generate-rubric")
def generate_rubric(data: dict):
    team_name = data.get("team_name", "")
    challenge = data.get("challenge", "")
    event_id = data.get("event_id", 1)
    cache_key = f"rubric_{team_name}_{challenge}"
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT content FROM ai_responses WHERE response_type = ? AND details = ? AND event_id = ?",
        ("rubric", cache_key, event_id)
    )
    cached = cursor.fetchone()
    if cached:
        conn.close()
        return {"rubric": cached["content"], "cached": True}
    prompt = f"""Generate a structured judging rubric for team '{team_name}' working on '{challenge}'. 4 criteria, each with name, description, score out of 10. Return only the rubric."""
    result = call_llm(prompt, "1. Innovation (0-10)\n2. Technical (0-10)\n3. Impact (0-10)\n4. Presentation (0-10)")
    cursor.execute(
        "INSERT INTO ai_responses (event_id, response_type, content, details) VALUES (?, ?, ?, ?)",
        (event_id, "rubric", result, cache_key)
    )
    conn.commit()
    conn.close()
    return {"rubric": result, "cached": False}

@app.post("/explain-anomaly")
def explain_anomaly(data: dict):
    team_name = data.get("team_name", "")
    judge_name = data.get("judge_name", "")
    judge_score = data.get("judge_score", 0)
    panel_average = data.get("panel_average", 0)
    threshold = data.get("threshold", 2.0)
    prompt = f"""Score anomaly: Judge {judge_name} scored {judge_score}/10 for {team_name}, panel average is {panel_average}/10 (deviation: {abs(judge_score - panel_average):.1f} pts, threshold: {threshold}).
Write 2-3 sentences explaining the anomaly and what the committee should do. Return only the explanation."""
    result = call_llm(prompt, f"Judge {judge_name} scored {judge_score}/10 vs panel average {panel_average:.1f}/10. Review before publishing.")
    return {"explanation": result}

@app.post("/compatibility-summary")
def compatibility_summary(data: dict):
    team_name = data.get("team_name", "")
    members = data.get("members", [])
    event_id = data.get("event_id", 1)
    members_signature = "_".join(sorted([m["name"] for m in members]))
    cache_key = f"compatibility_{team_name}_{members_signature}"
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT content FROM ai_responses WHERE response_type = ? AND details = ? AND event_id = ?",
        ("compatibility", cache_key, event_id)
    )
    cached = cursor.fetchone()
    if cached:
        conn.close()
        return {"summary": cached["content"], "cached": True}
    members_text = "\n".join([f"- {m['name']}: {m['skill']}" for m in members])
    prompt = f"""Write a 2-sentence compatibility summary for team {team_name}:\n{members_text}\nReturn only the summary."""
    result = call_llm(prompt, "This team brings complementary skills for strong collaboration.")
    cursor.execute(
        "INSERT INTO ai_responses (event_id, response_type, content, details) VALUES (?, ?, ?, ?)",
        (event_id, "compatibility", result, cache_key)
    )
    conn.commit()
    conn.close()
    return {"summary": result, "cached": False}

@app.post("/configure-event")
def configure_event(data: dict):
    description = data.get("description", "")
    conversation_history = data.get("history", [])
    messages = [
        {"role": "system", "content": """Extract event structure from natural language. Return ONLY valid JSON.
If enough info: {"event_name":"name","event_type":"hackathon/case competition/sports/coding/other","team_size":3,"stages":["Stage 1","Stage 2"],"num_judges":2,"scoring_criteria":["Criterion 1"],"advancement_rule":"top X teams advance","communication_touchpoints":["welcome email"],"clarification_needed":null}
If missing info: {"clarification_needed":"Your question here"}
Return ONLY JSON."""}
    ]
    for msg in conversation_history:
        messages.append(msg)
    messages.append({"role": "user", "content": description})
    try:
        response = client.chat.completions.create(model="openai/gpt-4o-mini", messages=messages)
        result = response.choices[0].message.content
        parsed = json.loads(result)
        return {"config": parsed, "status": "complete" if not parsed.get("clarification_needed") else "needs_clarification"}
    except Exception as e:
        return {"config": None, "status": "error", "error": str(e)}

# ═══════════════════════════════════════════════════════════
# PARTICIPANTS (event-scoped)
# ═══════════════════════════════════════════════════════════

@app.post("/participants")
def add_participant(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT OR IGNORE INTO participants (event_id, name, email, skill, institution) VALUES (?, ?, ?, ?, ?)",
        (data.get("event_id", 1), data.get("name"), data.get("email"), data.get("skill"), data.get("institution", ""))
    )
    conn.commit()
    pid = cursor.lastrowid
    conn.close()
    return {"message": "Participant added", "id": pid}

@app.get("/participants")
def get_participants(event_id: int = 1):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT p.*, t.name AS team_name
        FROM participants p
        LEFT JOIN team_members tm ON p.id = tm.participant_id
        LEFT JOIN teams t ON tm.team_id = t.id
        WHERE p.event_id = ?
    """, (event_id,))
    participants = []
    for row in cursor.fetchall():
        p = dict(row)
        p["team_status"] = f"Teamed ({p['team_name']})" if p["team_name"] else "Looking for Team"
        p["looking"] = p["team_name"] is None
        participants.append(p)
    conn.close()
    return {"participants": participants}

@app.get("/participants/{participant_id}")
def get_participant(participant_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM participants WHERE id = ?", (participant_id,))
    participant = cursor.fetchone()
    conn.close()
    if not participant:
        return {"error": "Participant not found"}
    p = dict(participant)
    current_stage = p.get("stage", "roster")
    stage_keys = ["roster", "development", "hacking", "evaluation", "demo", "final"]
    all_stages = [
        {"key": "roster",      "label": "Registration",  "icon": "how_to_reg"},
        {"key": "development", "label": "Development",   "icon": "code"},
        {"key": "hacking",     "label": "Hacking Phase", "icon": "terminal"},
        {"key": "evaluation",  "label": "Evaluation",    "icon": "analytics"},
        {"key": "demo",        "label": "Final Demo",    "icon": "workspace_premium"},
        {"key": "final",       "label": "Results",       "icon": "stars"},
    ]
    current_index = next((i for i, s in enumerate(all_stages) if s["key"] == current_stage), 0)
    timeline = []
    for i, stage in enumerate(all_stages):
        stage["status"] = "completed" if i < current_index else "active" if i == current_index else "pending"
        timeline.append(stage)
    return {"participant": p, "timeline": timeline, "notifications": [
        {"type": "info", "message": f"You are at: {all_stages[current_index]['label']}", "time": "Now"}
    ]}

@app.get("/participants/by-email/{email}")
def get_participant_by_email(email: str, event_id: int = 1):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM participants WHERE email = ? AND event_id = ?", (email, event_id))
    row = cursor.fetchone()
    conn.close()
    if not row:
        return {"error": "Participant not found", "found": False}
    return {"participant": dict(row), "found": True}

@app.put("/participants/{participant_id}/stage")
def update_participant_stage(participant_id: int, data: dict):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("UPDATE participants SET stage = ? WHERE id = ?", (data.get("stage"), participant_id))
    conn.commit()
    conn.close()
    return {"message": "Stage updated"}

@app.delete("/participants/{participant_id}")
def delete_participant(participant_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM team_members WHERE participant_id = ?", (participant_id,))
    cursor.execute("DELETE FROM participants WHERE id = ?", (participant_id,))
    conn.commit()
    conn.close()
    return {"message": "Participant deleted"}

@app.post("/upload-roster")
async def upload_roster(file: UploadFile = File(...), event_id: int = 1):
    content = await file.read()
    text = content.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    conn = get_db()
    cursor = conn.cursor()
    count = 0
    for row in reader:
        row = {k.strip().lower(): v.strip() for k, v in row.items()}
        name  = row.get("name", "")
        email = row.get("email", "")
        skill = row.get("skill") or row.get("role") or row.get("track", "")
        inst  = row.get("institution") or row.get("college") or row.get("university", "")
        if not email:
            continue
        cursor.execute("""
            INSERT OR IGNORE INTO participants (event_id, name, email, skill, institution)
            VALUES (?, ?, ?, ?, ?)
        """, (event_id, name, email, skill, inst))
        count += 1
    cursor.execute(
        "INSERT INTO activity_log (event_id, action, details) VALUES (?, ?, ?)",
        (event_id, "roster_uploaded", f"{count} participants imported")
    )
    conn.commit()
    conn.close()
    return {"success": True, "count": count}

# ═══════════════════════════════════════════════════════════
# TEAMS (event-scoped)
# ═══════════════════════════════════════════════════════════

@app.post("/teams")
def create_team(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO teams (event_id, name, rationale, status) VALUES (?, ?, ?, ?)",
        (data.get("event_id", 1), data.get("name"), data.get("rationale", ""), "pending")
    )
    conn.commit()
    team_id = cursor.lastrowid
    for pid in data.get("participant_ids", []):
        cursor.execute("INSERT INTO team_members (team_id, participant_id) VALUES (?, ?)", (team_id, pid))
    conn.commit()
    conn.close()
    return {"message": "Team created", "id": team_id}

@app.get("/teams")
def get_teams(event_id: int = 1):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM teams WHERE event_id = ?", (event_id,))
    teams = [dict(row) for row in cursor.fetchall()]
    for team in teams:
        cursor.execute("""
            SELECT p.id, p.name, p.skill, p.email, p.institution
            FROM team_members tm
            JOIN participants p ON tm.participant_id = p.id
            WHERE tm.team_id = ?
        """, (team["id"],))
        team["members"] = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return {"teams": teams}

@app.delete("/teams/{team_id}")
def delete_team(team_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM team_members WHERE team_id = ?", (team_id,))
    cursor.execute("DELETE FROM teams WHERE id = ?", (team_id,))
    conn.commit()
    conn.close()
    return {"message": "Team deleted"}

@app.post("/generate-teams")
def generate_teams(data: dict = {}):
    event_id = data.get("event_id", 1) if data else 1
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT p.* FROM participants p
        LEFT JOIN team_members tm ON p.id = tm.participant_id
        WHERE tm.participant_id IS NULL AND p.event_id = ?
    """, (event_id,))
    participants = [dict(r) for r in cursor.fetchall()]
    if not participants:
        conn.close()
        return {"teams": [], "count": 0, "message": "No unassigned participants found"}

    def normalize(skill):
        s = (skill or "").lower().strip()
        if s in ["frontend","fe","front-end","ui","react","vue","angular"]: return "frontend"
        if s in ["backend","be","back-end","api","node","python","java"]: return "backend"
        if s in ["design","designer","ux","graphic","figma"]: return "design"
        return "other"

    frontend = [p for p in participants if normalize(p.get("skill")) == "frontend"]
    backend  = [p for p in participants if normalize(p.get("skill")) == "backend"]
    design   = [p for p in participants if normalize(p.get("skill")) == "design"]
    others   = [p for p in participants if normalize(p.get("skill")) == "other"]

    teams_created = []
    team_num = cursor.execute("SELECT COUNT(*) FROM teams WHERE event_id = ?", (event_id,)).fetchone()[0] + 1

    while frontend and backend and design:
        fe, be, de = frontend.pop(0), backend.pop(0), design.pop(0)
        for _ in range(10):
            colleges = {fe.get("institution",""), be.get("institution",""), de.get("institution","")}
            if len(colleges) == 3: break
            if frontend and fe.get("institution") == be.get("institution"):
                frontend.append(fe); fe = frontend.pop(0)
            elif backend and be.get("institution") == de.get("institution"):
                backend.append(be); be = backend.pop(0)

        team_name = f"Team {team_num:02d}"
        cursor.execute(
            "INSERT INTO teams (event_id, name, rationale, status) VALUES (?, ?, ?, ?)",
            (event_id, team_name, "", "draft")
        )
        team_id = cursor.lastrowid
        members = [fe, be, de]
        for m in members:
            cursor.execute("INSERT INTO team_members (team_id, participant_id) VALUES (?, ?)", (team_id, m["id"]))

        try:
            members_text = "\n".join([f"- {m['name']}: {m['skill']}" for m in members])
            rationale = call_llm(
                f"Write a 2-sentence rationale for why this team is strong:\n{members_text}\nReturn only the rationale.",
                "This team brings complementary skills for strong collaboration."
            )
            cursor.execute("UPDATE teams SET rationale = ? WHERE id = ?", (rationale, team_id))
        except:
            rationale = "This team brings complementary skills for strong collaboration."

        teams_created.append({"id": team_id, "name": team_name, "members": members, "rationale": rationale})
        team_num += 1

    leftover = frontend + backend + design + others
    while len(leftover) >= 3:
        group, leftover = leftover[:3], leftover[3:]
        team_name = f"Team {team_num:02d}"
        cursor.execute(
            "INSERT INTO teams (event_id, name, rationale, status) VALUES (?, ?, ?, ?)",
            (event_id, team_name, "Fallback team — skill balance unavailable.", "draft")
        )
        team_id = cursor.lastrowid
        for m in group:
            cursor.execute("INSERT INTO team_members (team_id, participant_id) VALUES (?, ?)", (team_id, m["id"]))
        teams_created.append({"id": team_id, "name": team_name, "members": group})
        team_num += 1

    cursor.execute(
        "INSERT INTO activity_log (event_id, action, details) VALUES (?, ?, ?)",
        (event_id, "teams_generated", f"{len(teams_created)} teams formed from {len(participants)} participants")
    )
    conn.commit()
    conn.close()
    return {"teams": teams_created, "count": len(teams_created)}

@app.post("/approve-teams")
def approve_teams(data: dict = {}):
    event_id = data.get("event_id", 1) if data else 1
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("UPDATE teams SET status = 'approved' WHERE status = 'draft' AND event_id = ?", (event_id,))
    affected = cursor.rowcount
    cursor.execute(
        "INSERT INTO activity_log (event_id, action, details) VALUES (?, ?, ?)",
        (event_id, "teams_approved", f"{affected} teams approved and published")
    )
    conn.commit()
    conn.close()
    return {"success": True, "approved": affected}

@app.get("/teams/pending-approval")
def get_pending_teams(event_id: int = 1):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT COUNT(*) as count FROM teams WHERE status = 'draft' AND event_id = ?", (event_id,))
    row = dict(cursor.fetchone())
    conn.close()
    return {"pending": row["count"]}

# ═══════════════════════════════════════════════════════════
# SCORES (event-scoped)
# ═══════════════════════════════════════════════════════════

@app.post("/scores")
def submit_score(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO scores (event_id, team_id, judge_name, score) VALUES (?, ?, ?, ?)",
        (data.get("event_id", 1), data.get("team_id"), data.get("judge_name"), data.get("score"))
    )
    cursor.execute(
        "INSERT INTO activity_log (event_id, action, details) VALUES (?, ?, ?)",
        (data.get("event_id", 1), "score_submitted",
         f"{data.get('judge_name')} scored team {data.get('team_id')}: {data.get('score')}")
    )
    conn.commit()
    conn.close()
    return {"message": "Score submitted"}

@app.get("/scores/{team_id}")
def get_scores(team_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM scores WHERE team_id = ?", (team_id,))
    scores = [dict(row) for row in cursor.fetchall()]
    avg = sum(s["score"] for s in scores) / len(scores) if scores else 0
    anomalies = [s for s in scores if abs(s["score"] - avg) > 2.0] if scores else []
    conn.close()
    return {"scores": scores, "average": avg, "anomalies": anomalies}

# ═══════════════════════════════════════════════════════════
# STAGES
# ═══════════════════════════════════════════════════════════

@app.get("/event-stages")
def get_event_stages(event_id: int = 1):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT stage, COUNT(*) as count FROM participants WHERE event_id = ? GROUP BY stage",
        (event_id,)
    )
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return {"stages": rows}

@app.post("/advance-stage")
def advance_stage(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    event_id = data.get("event_id", 1)
    from_stage = data.get("from_stage")
    to_stage = data.get("to_stage")
    team_id = data.get("team_id")
    if team_id:
        cursor.execute("""
            UPDATE participants SET stage = ?
            WHERE id IN (SELECT participant_id FROM team_members WHERE team_id = ?)
            AND event_id = ?
        """, (to_stage, team_id, event_id))
    else:
        cursor.execute(
            "UPDATE participants SET stage = ? WHERE stage = ? AND event_id = ?",
            (to_stage, from_stage, event_id)
        )
    affected = cursor.rowcount
    cursor.execute(
        "INSERT INTO activity_log (event_id, action, details) VALUES (?, ?, ?)",
        (event_id, "stage_advanced", f"{affected} participants moved from '{from_stage}' to '{to_stage}'")
    )
    conn.commit()
    conn.close()
    return {"success": True, "affected": affected}

# ═══════════════════════════════════════════════════════════
# ACTIVITY LOG
# ═══════════════════════════════════════════════════════════

@app.get("/activity-log")
def get_activity_log(event_id: int = 1):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM activity_log WHERE event_id = ? ORDER BY created_at DESC LIMIT 50",
        (event_id,)
    )
    logs = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return {"logs": logs}