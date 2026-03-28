const express = require('express');
const { Pool } = require('pg');
const path = require('path');
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const pool = new Pool({
  host:     process.env.DB_HOST     || 'localhost',
  database: process.env.DB_NAME     || 'testraildb',
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS test_suites (
      id         SERIAL PRIMARY KEY,
      name       VARCHAR(200) NOT NULL,
      created_by VARCHAR(100) NOT NULL,
      created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS sections (
      id        SERIAL PRIMARY KEY,
      suite_id  INTEGER NOT NULL REFERENCES test_suites(id) ON DELETE CASCADE,
      name      VARCHAR(200) NOT NULL,
      persona   VARCHAR(100)
    );
    CREATE TABLE IF NOT EXISTS test_cases (
      id              SERIAL PRIMARY KEY,
      section_id      INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      title           VARCHAR(300) NOT NULL,
      preconditions   TEXT,
      steps           TEXT NOT NULL,
      expected_result TEXT NOT NULL,
      requirement_id  VARCHAR(50)
    );
    CREATE TABLE IF NOT EXISTS test_runs (
      id         SERIAL PRIMARY KEY,
      suite_id   INTEGER NOT NULL REFERENCES test_suites(id) ON DELETE CASCADE,
      name       VARCHAR(200) NOT NULL,
      assigned_to VARCHAR(100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS test_results (
      id         SERIAL PRIMARY KEY,
      run_id     INTEGER NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
      case_id    INTEGER NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
      status     VARCHAR(20) NOT NULL DEFAULT 'untested',
      comment    TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(run_id, case_id)
    );
    CREATE TABLE IF NOT EXISTS defects (
      id               SERIAL PRIMARY KEY,
      run_id           INTEGER NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
      case_id          INTEGER NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
      title            VARCHAR(300) NOT NULL,
      steps_to_repro   TEXT NOT NULL,
      expected         TEXT NOT NULL,
      actual           TEXT NOT NULL,
      severity         VARCHAR(20) NOT NULL,
      priority         VARCHAR(20) NOT NULL,
      jira_ref         VARCHAR(50),
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  console.log('TestRail DB ready.');
}

// ── Test Suites ───────────────────────────────────────────────────────────────
app.get('/api/suites', async (req, res) => {
  const r = await pool.query('SELECT * FROM test_suites ORDER BY created_at DESC');
  res.json(r.rows);
});
app.post('/api/suites', async (req, res) => {
  const { name, created_by } = req.body;
  if (!name || !created_by) return res.status(400).json({ error: 'name and created_by required' });
  const r = await pool.query(
    'INSERT INTO test_suites (name, created_by) VALUES ($1, $2) RETURNING *',
    [name, created_by]);
  res.status(201).json(r.rows[0]);
});
app.delete('/api/suites/:id', async (req, res) => {
  await pool.query('DELETE FROM test_suites WHERE id = $1', [req.params.id]);
  res.status(204).send();
});

// ── Sections ──────────────────────────────────────────────────────────────────
app.get('/api/suites/:id/sections', async (req, res) => {
  const r = await pool.query('SELECT * FROM sections WHERE suite_id = $1 ORDER BY id', [req.params.id]);
  res.json(r.rows);
});
app.post('/api/suites/:id/sections', async (req, res) => {
  const { name, persona } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  const r = await pool.query(
    'INSERT INTO sections (suite_id, name, persona) VALUES ($1, $2, $3) RETURNING *',
    [req.params.id, name, persona || null]);
  res.status(201).json(r.rows[0]);
});
app.delete('/api/sections/:id', async (req, res) => {
  await pool.query('DELETE FROM sections WHERE id = $1', [req.params.id]);
  res.status(204).send();
});

// ── Test Cases ────────────────────────────────────────────────────────────────
app.get('/api/sections/:id/cases', async (req, res) => {
  const r = await pool.query('SELECT * FROM test_cases WHERE section_id = $1 ORDER BY id', [req.params.id]);
  res.json(r.rows);
});
app.post('/api/sections/:id/cases', async (req, res) => {
  const { title, preconditions, steps, expected_result, requirement_id } = req.body;
  if (!title || !steps || !expected_result) return res.status(400).json({ error: 'title, steps, expected_result required' });
  const r = await pool.query(
    `INSERT INTO test_cases (section_id, title, preconditions, steps, expected_result, requirement_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [req.params.id, title, preconditions || null, steps, expected_result, requirement_id || null]);
  res.status(201).json(r.rows[0]);
});
app.put('/api/cases/:id', async (req, res) => {
  const { title, preconditions, steps, expected_result, requirement_id } = req.body;
  const r = await pool.query(
    `UPDATE test_cases SET title=$1, preconditions=$2, steps=$3, expected_result=$4, requirement_id=$5
     WHERE id=$6 RETURNING *`,
    [title, preconditions, steps, expected_result, requirement_id, req.params.id]);
  res.json(r.rows[0]);
});
app.delete('/api/cases/:id', async (req, res) => {
  await pool.query('DELETE FROM test_cases WHERE id = $1', [req.params.id]);
  res.status(204).send();
});

// ── Test Runs ─────────────────────────────────────────────────────────────────
app.get('/api/suites/:id/runs', async (req, res) => {
  const r = await pool.query('SELECT * FROM test_runs WHERE suite_id = $1 ORDER BY created_at DESC', [req.params.id]);
  res.json(r.rows);
});
app.post('/api/suites/:id/runs', async (req, res) => {
  const { name, assigned_to } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  const run = await pool.query(
    'INSERT INTO test_runs (suite_id, name, assigned_to) VALUES ($1, $2, $3) RETURNING *',
    [req.params.id, name, assigned_to || null]);

  // Auto-create untested result rows for all cases in this suite
  const cases = await pool.query(`
    SELECT tc.id FROM test_cases tc
    JOIN sections s ON tc.section_id = s.id
    WHERE s.suite_id = $1`, [req.params.id]);
  for (const c of cases.rows) {
    await pool.query(
      'INSERT INTO test_results (run_id, case_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [run.rows[0].id, c.id]);
  }
  res.status(201).json(run.rows[0]);
});
app.delete('/api/runs/:id', async (req, res) => {
  await pool.query('DELETE FROM test_runs WHERE id = $1', [req.params.id]);
  res.status(204).send();
});

// ── Test Results ──────────────────────────────────────────────────────────────
app.get('/api/runs/:id/results', async (req, res) => {
  const r = await pool.query(`
    SELECT tr.*, tc.title, tc.requirement_id, tc.steps, tc.expected_result, tc.preconditions,
           s.name as section_name, s.persona
    FROM test_results tr
    JOIN test_cases tc ON tr.case_id = tc.id
    JOIN sections s ON tc.section_id = s.id
    ORDER BY s.id, tc.id`, [req.params.id]);

  // Filter manually since parameterized didn't bind run_id in join
  const results = await pool.query(`
    SELECT tr.*, tc.title, tc.requirement_id, tc.steps, tc.expected_result, tc.preconditions,
           s.name as section_name, s.persona
    FROM test_results tr
    JOIN test_cases tc ON tr.case_id = tc.id
    JOIN sections s ON tc.section_id = s.id
    WHERE tr.run_id = $1
    ORDER BY s.id, tc.id`, [req.params.id]);
  res.json(results.rows);
});

app.put('/api/results/:runId/:caseId', async (req, res) => {
  const { status, comment } = req.body;
  const r = await pool.query(`
    INSERT INTO test_results (run_id, case_id, status, comment, updated_at)
    VALUES ($1, $2, $3, $4, NOW())
    ON CONFLICT (run_id, case_id) DO UPDATE
      SET status = $3, comment = $4, updated_at = NOW()
    RETURNING *`,
    [req.params.runId, req.params.caseId, status, comment || null]);
  res.json(r.rows[0]);
});

// ── Defects ───────────────────────────────────────────────────────────────────
app.get('/api/runs/:id/defects', async (req, res) => {
  const r = await pool.query(`
    SELECT d.*, tc.title as case_title
    FROM defects d JOIN test_cases tc ON d.case_id = tc.id
    WHERE d.run_id = $1 ORDER BY d.created_at DESC`, [req.params.id]);
  res.json(r.rows);
});
app.post('/api/runs/:id/defects', async (req, res) => {
  const { case_id, title, steps_to_repro, expected, actual, severity, priority, jira_ref } = req.body;
  if (!case_id || !title || !steps_to_repro || !expected || !actual || !severity || !priority) {
    return res.status(400).json({ error: 'All defect fields are required' });
  }
  const r = await pool.query(`
    INSERT INTO defects (run_id, case_id, title, steps_to_repro, expected, actual, severity, priority, jira_ref)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.params.id, case_id, title, steps_to_repro, expected, actual, severity, priority, jira_ref || null]);
  res.status(201).json(r.rows[0]);
});
app.delete('/api/defects/:id', async (req, res) => {
  await pool.query('DELETE FROM defects WHERE id = $1', [req.params.id]);
  res.status(204).send();
});

// ── Report ────────────────────────────────────────────────────────────────────
app.get('/api/runs/:id/report', async (req, res) => {
  const run = await pool.query('SELECT * FROM test_runs WHERE id = $1', [req.params.id]);
  const results = await pool.query(`
    SELECT tr.status, COUNT(*) as count FROM test_results tr WHERE tr.run_id = $1
    GROUP BY tr.status`, [req.params.id]);
  const defects = await pool.query('SELECT COUNT(*) as count FROM defects WHERE run_id = $1', [req.params.id]);
  const coverage = await pool.query(`
    SELECT tc.requirement_id, COUNT(*) as case_count,
           SUM(CASE WHEN tr.status = 'passed' THEN 1 ELSE 0 END) as passed
    FROM test_results tr
    JOIN test_cases tc ON tr.case_id = tc.id
    WHERE tr.run_id = $1 AND tc.requirement_id IS NOT NULL
    GROUP BY tc.requirement_id`, [req.params.id]);

  const statusMap = {};
  results.rows.forEach(r => { statusMap[r.status] = parseInt(r.count); });

  res.json({
    run: run.rows[0],
    summary: {
      total:    (statusMap.passed || 0) + (statusMap.failed || 0) + (statusMap.blocked || 0) + (statusMap.untested || 0),
      passed:   statusMap.passed   || 0,
      failed:   statusMap.failed   || 0,
      blocked:  statusMap.blocked  || 0,
      untested: statusMap.untested || 0,
    },
    defect_count: parseInt(defects.rows[0].count),
    requirements_coverage: coverage.rows,
  });
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 4000;
initDB()
  .then(() => app.listen(PORT, () => console.log(`TestRail sim running on port ${PORT}`)))
  .catch(err => { console.error(err); process.exit(1); });
