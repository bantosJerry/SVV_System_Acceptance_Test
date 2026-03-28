const express = require('express');
const { Pool } = require('pg');
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

const pool = new Pool({
  host:     process.env.DB_HOST     || 'localhost',
  database: process.env.DB_NAME     || 'appdb',
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id         SERIAL PRIMARY KEY,
      name       VARCHAR(100) NOT NULL,
      email      VARCHAR(100) NOT NULL UNIQUE,
      role       VARCHAR(20)  NOT NULL DEFAULT 'viewer',
      created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id          SERIAL PRIMARY KEY,
      title       VARCHAR(200) NOT NULL,
      description TEXT,
      status      VARCHAR(20)  NOT NULL DEFAULT 'open',
      priority    VARCHAR(10)  NOT NULL DEFAULT 'medium',
      assigned_to INTEGER REFERENCES users(id),
      created_by  INTEGER REFERENCES users(id),
      due_date    DATE,
      created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS comments (
      id         SERIAL PRIMARY KEY,
      task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id),
      body       TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Seed data
    INSERT INTO users (name, email, role) VALUES
      ('Alice Manager', 'alice@company.com', 'manager'),
      ('Bob Developer', 'bob@company.com', 'developer'),
      ('Carol Viewer',  'carol@company.com', 'viewer')
    ON CONFLICT (email) DO NOTHING;

    INSERT INTO tasks (title, description, status, priority, assigned_to, created_by, due_date) VALUES
      ('Build login page',    'Implement the login UI',         'open',        'high',   2, 1, NOW() + INTERVAL '7 days'),
      ('Write API docs',      'Document all REST endpoints',    'in_progress', 'medium', 2, 1, NOW() + INTERVAL '14 days'),
      ('Fix navbar bug',      'Navbar overlaps on mobile',      'open',        'low',    2, 1, NOW() + INTERVAL '3 days'),
      ('Deploy to staging',   'Push current build to staging',  'closed',      'high',   1, 1, NOW() - INTERVAL '1 day'),
      ('Review pull request', 'Review PR #42',                  'open',        'medium', 1, 2, NOW() + INTERVAL '2 days')
    ON CONFLICT DO NOTHING;
  `);
  console.log('App DB ready.');
}

// ── USERS ─────────────────────────────────────────────────────────────────────

app.get('/api/users', async (req, res) => {
  const result = await pool.query('SELECT id, name, email, role, created_at FROM users ORDER BY id');
  res.json(result.rows);
});

app.post('/api/users', async (req, res) => {
  const { name, email, role } = req.body;
  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' });
  }

  // ── BUG 1 (Alice — Manager persona) ──────────────────────────────────────
  // When creating a new user, the role is always saved as 'viewer' regardless
  // of what was submitted. Alice tries to create a manager-role user and finds
  // the role is wrong on the profile page.
  // Fix: change 'viewer' below to  role || 'viewer'
  const result = await pool.query(
    'INSERT INTO users (name, email, role) VALUES ($1, $2, $3) RETURNING id, name, email, role',
    [name, email, 'viewer']   // BUG: hardcoded 'viewer' ignores the submitted role
  );
  res.status(201).json(result.rows[0]);
});

app.get('/api/users/:id', async (req, res) => {
  const result = await pool.query('SELECT id, name, email, role, created_at FROM users WHERE id = $1', [req.params.id]);
  if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
  res.json(result.rows[0]);
});

// ── TASKS ─────────────────────────────────────────────────────────────────────

app.get('/api/tasks', async (req, res) => {
  const { status, assigned_to } = req.query;
  let query = `
    SELECT t.*, u.name as assignee_name
    FROM tasks t
    LEFT JOIN users u ON t.assigned_to = u.id
    WHERE 1=1
  `;
  const params = [];
  if (status) { params.push(status); query += ` AND t.status = $${params.length}`; }
  if (assigned_to) { params.push(assigned_to); query += ` AND t.assigned_to = $${params.length}`; }
  query += ' ORDER BY t.created_at DESC';
  const result = await pool.query(query, params);
  res.json(result.rows);
});

app.post('/api/tasks', async (req, res) => {
  const { title, description, priority, assigned_to, created_by, due_date } = req.body;
  if (!title) return res.status(400).json({ error: 'title is required' });
  const result = await pool.query(
    `INSERT INTO tasks (title, description, priority, assigned_to, created_by, due_date)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [title, description || null, priority || 'medium', assigned_to || null, created_by || null, due_date || null]
  );
  res.status(201).json(result.rows[0]);
});

app.get('/api/tasks/:id', async (req, res) => {
  const result = await pool.query(`
    SELECT t.*, u.name as assignee_name
    FROM tasks t LEFT JOIN users u ON t.assigned_to = u.id
    WHERE t.id = $1`, [req.params.id]);
  if (!result.rows.length) return res.status(404).json({ error: 'Task not found' });
  res.json(result.rows[0]);
});

app.put('/api/tasks/:id', async (req, res) => {
  const { title, description, status, priority, assigned_to, due_date } = req.body;
  const found = await pool.query('SELECT * FROM tasks WHERE id = $1', [req.params.id]);
  if (!found.rows.length) return res.status(404).json({ error: 'Task not found' });

  const t = found.rows[0];

  // ── BUG 2 (Bob — Developer persona) ──────────────────────────────────────
  // Closing a task (status = 'closed') does not update the updated_at timestamp.
  // Bob closes a task and the task list still shows the old timestamp.
  // Fix: change NOW() in the SET clause — it is already correct below,
  // but the WHERE clause has an extra condition that prevents the update
  // when status changes to 'closed':
  //   AND status != 'closed'   ← remove this line
  const result = await pool.query(
    `UPDATE tasks SET
       title       = $1,
       description = $2,
       status      = $3,
       priority    = $4,
       assigned_to = $5,
       due_date    = $6,
       updated_at  = NOW()
     WHERE id = $7 AND status != 'closed'
     RETURNING *`,
    [
      title       || t.title,
      description !== undefined ? description : t.description,
      status      || t.status,
      priority    || t.priority,
      assigned_to !== undefined ? assigned_to : t.assigned_to,
      due_date    !== undefined ? due_date    : t.due_date,
      req.params.id
    ]
  );

  // Returns the old row because the update was silently blocked
  res.json(result.rows[0] || t);
});

app.delete('/api/tasks/:id', async (req, res) => {
  const result = await pool.query('DELETE FROM tasks WHERE id = $1 RETURNING id', [req.params.id]);
  if (!result.rows.length) return res.status(404).json({ error: 'Task not found' });
  res.status(204).send();
});

// ── COMMENTS ──────────────────────────────────────────────────────────────────

app.get('/api/tasks/:id/comments', async (req, res) => {
  const result = await pool.query(`
    SELECT c.*, u.name as author_name
    FROM comments c JOIN users u ON c.user_id = u.id
    WHERE c.task_id = $1 ORDER BY c.created_at ASC`, [req.params.id]);
  res.json(result.rows);
});

app.post('/api/tasks/:id/comments', async (req, res) => {
  const { user_id, body } = req.body;
  if (!user_id || !body) return res.status(400).json({ error: 'user_id and body are required' });

  // ── BUG 3 (Carol — Viewer persona) ───────────────────────────────────────
  // The API allows any user to post a comment regardless of role.
  // Carol has role 'viewer' — viewers should only be able to read, not write.
  // Expected: 403 Forbidden for viewer role.
  // Actual: comment is saved successfully.
  // Fix: add a role check before inserting:
  //   const user = await pool.query('SELECT role FROM users WHERE id = $1', [user_id]);
  //   if (user.rows[0]?.role === 'viewer') return res.status(403).json({ error: 'Viewers cannot post comments' });
  const result = await pool.query(
    'INSERT INTO comments (task_id, user_id, body) VALUES ($1, $2, $3) RETURNING *',
    [req.params.id, user_id, body]
  );
  res.status(201).json(result.rows[0]);
});

// ── HEALTH ────────────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 3000;
initDB()
  .then(() => app.listen(PORT, () => console.log(`App running on port ${PORT}`)))
  .catch(err => { console.error(err); process.exit(1); });
