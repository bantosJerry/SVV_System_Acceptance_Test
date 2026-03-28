# NUTSOE 812 — Week 7 Lab
## User Persona Testing: Executing Black-Box UAT Scripts

**Only requirement: Docker Desktop must be installed and running.**

---

## Start the Lab

```bash
docker compose up --build -d
```

Then open two browser tabs:

| URL | What it is |
|---|---|
| `http://localhost:4000` | TestRail — your test management tool |
| `http://localhost:3000` | The app under test (Task Manager API) |

---

## The App Under Test

The app is a Task Manager with three user types:

| User | Email | Role |
|---|---|---|
| Alice Manager | alice@company.com | manager |
| Bob Developer | bob@company.com | developer |
| Carol Viewer | carol@company.com | viewer |

The app exposes these endpoints. You will test them through the personas:

| Endpoint | What it does |
|---|---|
| `GET /api/users` | List all users |
| `POST /api/users` | Create a new user |
| `GET /api/users/:id` | Get a user by ID |
| `GET /api/tasks` | List tasks (filter by `?status=` or `?assigned_to=`) |
| `POST /api/tasks` | Create a task |
| `GET /api/tasks/:id` | Get a task |
| `PUT /api/tasks/:id` | Update a task |
| `DELETE /api/tasks/:id` | Delete a task |
| `GET /api/tasks/:id/comments` | List comments on a task |
| `POST /api/tasks/:id/comments` | Post a comment |

To call the API from your terminal:
```bash
# List all users
curl http://localhost:3000/api/users

# Create a user with manager role
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Dave New","email":"dave@company.com","role":"manager"}'

# Close a task (set status to closed)
curl -X PUT http://localhost:3000/api/tasks/1 \
  -H "Content-Type: application/json" \
  -d '{"status":"closed"}'

# Post a comment as Carol (user id 3 — viewer)
curl -X POST http://localhost:3000/api/tasks/1/comments \
  -H "Content-Type: application/json" \
  -d '{"user_id":3,"body":"This looks good to me"}'
```

---

## The 3 Planted Bugs

The app has **3 real bugs** — one affecting each persona. You will discover them during execution.

| Bug | Persona affected | Which task triggers it |
|---|---|---|
| BUG 1 | Alice (Manager) | Creating a user with role = 'manager' |
| BUG 2 | Bob (Developer) | Closing a task via PUT |
| BUG 3 | Carol (Viewer) | Posting a comment as a viewer |

Do not read `app/server.js` before executing — find the bugs through testing first.

---

## Task 1 — TestRail Setup

1. Open `http://localhost:4000`
2. You are already logged in. Explore the sidebar:
   - **Test Suites** — where you create your suite
   - **Test Cases** — where you write your scripts
   - **Test Runs** — where you create a run
   - **Execute** — where you record Pass / Fail / Blocked
   - **Defects** — where you log failures
   - **Report** — your final export

---

## Task 2 — Create Test Suite

1. Go to **Test Suites**
2. Enter suite name: `UAT — [Your Name]` (e.g. `UAT — Alice Smith`)
3. Enter your name in the Created By field
4. Click **Create Suite**

---

## Task 3 — Design Test Cases

Go to **Test Cases**, select your suite, then:

**Step 1 — Add a section for each persona.** Click **+ Add Section / Persona** three times:

| Section name | Persona label |
|---|---|
| Alice — Manager Persona | Alice |
| Bob — Developer Persona | Bob |
| Carol — Viewer Persona | Carol |

Also add one section for a persona of your own design.

**Step 2 — Write at least 2 test cases per persona (minimum 6 total).** Click **+ Add Test Case** for each. Every case must include:

- **Title** — a clear, one-line description of what is being tested
- **Preconditions** — what must be true before the test runs
- **Steps** — numbered steps (what you will actually type or call)
- **Expected Result** — the specific, observable outcome that means the test passed
- **Requirement ID** — a reference ID you assign (e.g. `REQ-01`, `REQ-02`) for traceability

**Suggested test cases to get you started:**

*Alice — Manager Persona*
- Create a new user with role = 'manager' → check returned role field
- List all users → verify Alice appears with role = 'manager'

*Bob — Developer Persona*
- Update task 1 status to 'closed' → check status in GET /api/tasks/1
- Filter tasks by assigned_to=2 → verify only Bob's tasks appear

*Carol — Viewer Persona*
- Post a comment on task 1 as Carol (user_id=3) → check response status
- List comments on task 1 → verify comment appears / does not appear

---

## Task 4 — Create Test Run

1. Go to **Test Runs**
2. Select your suite
3. Click **+ Create Test Run**
4. Name it: `UAT Run 1 — Week 13`
5. Assign to: your name
6. Click **Create Run** — all your test cases are automatically added

---

## Task 5 — Execute Tests

1. Go to **Execute**
2. Select your test run
3. For each test case:
   - Call the app API using `curl` (commands above) or a tool like Postman
   - Click **Record** next to the test case
   - Set the result to **Passed**, **Failed**, or **Blocked**
   - Write a comment describing exactly what you observed (e.g. the actual response body)
   - Click **Save Result**

Execute all test cases. You should encounter 3 failures — one in each persona section.

---

## Task 6 — Log Defects

For each **Failed** test:

1. Go to **Defects**
2. Select your test run
3. Click **+ Log Defect**
4. Fill in all fields:
   - **Related Test Case** — select the case that failed
   - **Title** — short description of the bug
   - **Steps to Reproduce** — the exact curl command or steps
   - **Expected Behaviour** — what the test case said should happen
   - **Actual Behaviour** — what the app actually returned
   - **Severity** — how serious is the impact
   - **Priority** — how urgently it needs fixing
   - **Jira Reference** — assign a ticket number (e.g. `PROJ-101`)

**Severity guide:**

| Severity | Meaning |
|---|---|
| critical | Security breach or data corruption |
| high | Core feature is broken |
| medium | Feature works incorrectly in specific scenario |
| low | Minor issue, cosmetic or edge case |

---

## Task 7 — Generate Report

1. Go to **Report**
2. Select your test run
3. Review the summary statistics and requirements coverage table
4. Note any requirement IDs that have no linked test cases
5. To export: **File → Print → Save as PDF** in your browser

This PDF is your submission deliverable.

---

## Fixing the Bugs

After completing Tasks 1–7, open `app/server.js`. Each bug is marked with a comment block (`BUG 1`, `BUG 2`, `BUG 3`) explaining exactly what is wrong and what the fix is.

Apply each fix, then restart the app:
```bash
docker compose up --build -d
```

Re-execute your failed test cases in TestRail and update the results to **Passed**. Re-export the report.

---

## Useful Commands

```bash
# Start everything
docker compose up --build -d

# Restart the app after fixing a bug (no need to restart DB or TestRail)
docker compose up --build -d app

# View app logs
docker compose logs app

# Stop everything
docker compose down

# Full reset (wipes all TestRail data and app data)
docker compose down -v
```
