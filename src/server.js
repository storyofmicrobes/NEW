require('dotenv').config();
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const PDFDocument = require('pdfkit');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const APP_NAME = process.env.APP_NAME || 'EduTech LMS';

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: true, credentials: true }));
app.use(morgan('tiny'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  store: new PgSession({ pool: db.pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'change-this-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 1000 * 60 * 60 * 8 }
}));
app.use(express.static(path.join(__dirname, '..', 'public')));

function requireAuth(req, res, next) {
  if (req.session.user) return next();
  res.status(401).json({ error: 'Login required' });
}
function requireAdmin(req, res, next) {
  if (req.session.user && req.session.user.role === 'admin') return next();
  res.status(403).json({ error: 'Admin access required' });
}

app.get('/api/config', (req, res) => res.json({ appName: APP_NAME }));
app.get('/api/me', (req, res) => res.json({ user: req.session.user || null }));

app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password required' });
    const hash = bcrypt.hashSync(password, 10);
    const result = await db.query('INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,$4) RETURNING id,name,email,role', [name, email, hash, 'student']);
    req.session.user = result.rows[0];
    res.json({ user: result.rows[0] });
  } catch (err) {
    res.status(400).json({ error: 'Email already exists or invalid data' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const result = await db.query('SELECT * FROM users WHERE email=$1', [email]);
  const user = result.rows[0];
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid email or password' });
  req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  res.json({ user: req.session.user });
});
app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get('/api/dashboard', requireAuth, async (req, res) => {
  const users = await db.query('SELECT COUNT(*)::int AS count FROM users WHERE role=$1', ['student']);
  const courses = await db.query('SELECT COUNT(*)::int AS count FROM courses');
  const enrollments = await db.query('SELECT COUNT(*)::int AS count FROM enrollments');
  res.json({ students: users.rows[0].count, courses: courses.rows[0].count, enrollments: enrollments.rows[0].count });
});

app.get('/api/courses', requireAuth, async (req, res) => {
  const courses = await db.query(`
    SELECT c.*, COALESCE(e.progress,0) AS progress, COALESCE(e.completed,false) AS completed
    FROM courses c
    LEFT JOIN enrollments e ON e.course_id=c.id AND e.user_id=$1
    ORDER BY c.id DESC`, [req.session.user.id]);
  res.json(courses.rows);
});

app.post('/api/courses', requireAdmin, async (req, res) => {
  const { title, category, description, instructor, price, image_url } = req.body;
  const result = await db.query('INSERT INTO courses(title,category,description,instructor,price,image_url) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [title, category || '', description || '', instructor || '', price || 0, image_url || '']);
  res.json(result.rows[0]);
});

app.post('/api/enroll/:courseId', requireAuth, async (req, res) => {
  await db.query('INSERT INTO enrollments(user_id,course_id) VALUES($1,$2) ON CONFLICT(user_id,course_id) DO NOTHING', [req.session.user.id, req.params.courseId]);
  res.json({ ok: true });
});

app.get('/api/courses/:id', requireAuth, async (req, res) => {
  const course = await db.query('SELECT * FROM courses WHERE id=$1', [req.params.id]);
  const lessons = await db.query('SELECT * FROM lessons WHERE course_id=$1 ORDER BY lesson_order,id', [req.params.id]);
  const quizzes = await db.query('SELECT id,question,option_a,option_b,option_c,option_d FROM quizzes WHERE course_id=$1', [req.params.id]);
  const assignments = await db.query('SELECT * FROM assignments WHERE course_id=$1 ORDER BY id DESC', [req.params.id]);
  res.json({ course: course.rows[0], lessons: lessons.rows, quizzes: quizzes.rows, assignments: assignments.rows });
});

app.post('/api/lessons', requireAdmin, async (req, res) => {
  const { course_id, title, video_url, note_url, content, lesson_order } = req.body;
  const result = await db.query('INSERT INTO lessons(course_id,title,video_url,note_url,content,lesson_order) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [course_id, title, video_url || '', note_url || '', content || '', lesson_order || 1]);
  res.json(result.rows[0]);
});

app.post('/api/progress/:courseId', requireAuth, async (req, res) => {
  const progress = Math.max(0, Math.min(100, Number(req.body.progress || 0)));
  const completed = progress >= 100;
  await db.query('INSERT INTO enrollments(user_id,course_id,progress,completed) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,course_id) DO UPDATE SET progress=$3, completed=$4', [req.session.user.id, req.params.courseId, progress, completed]);
  if (completed) {
    const code = `CERT-${req.session.user.id}-${req.params.courseId}-${Date.now()}`;
    await db.query('INSERT INTO certificates(user_id,course_id,certificate_code) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [req.session.user.id, req.params.courseId, code]);
  }
  res.json({ ok: true, progress, completed });
});

app.post('/api/quiz/:courseId', requireAuth, async (req, res) => {
  const answers = req.body.answers || {};
  const q = await db.query('SELECT * FROM quizzes WHERE course_id=$1', [req.params.courseId]);
  let score = 0;
  q.rows.forEach(item => { if ((answers[item.id] || '').toUpperCase() === item.correct_option.toUpperCase()) score++; });
  await db.query('INSERT INTO quiz_attempts(user_id,course_id,score,total) VALUES($1,$2,$3,$4)', [req.session.user.id, req.params.courseId, score, q.rows.length]);
  res.json({ score, total: q.rows.length });
});

app.post('/api/submissions', requireAuth, async (req, res) => {
  const { assignment_id, answer } = req.body;
  await db.query('INSERT INTO submissions(assignment_id,user_id,answer) VALUES($1,$2,$3)', [assignment_id, req.session.user.id, answer]);
  res.json({ ok: true });
});

app.get('/api/certificate/:courseId', requireAuth, async (req, res) => {
  const course = await db.query('SELECT title FROM courses WHERE id=$1', [req.params.courseId]);
  if (!course.rows[0]) return res.status(404).send('Course not found');
  let cert = await db.query('SELECT * FROM certificates WHERE user_id=$1 AND course_id=$2 ORDER BY id DESC LIMIT 1', [req.session.user.id, req.params.courseId]);
  if (cert.rowCount === 0) {
    const code = `CERT-${req.session.user.id}-${req.params.courseId}-${Date.now()}`;
    cert = await db.query('INSERT INTO certificates(user_id,course_id,certificate_code) VALUES($1,$2,$3) RETURNING *', [req.session.user.id, req.params.courseId, code]);
  }
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="certificate.pdf"');
  doc.pipe(res);
  doc.fontSize(30).text(APP_NAME, { align: 'center' });
  doc.moveDown();
  doc.fontSize(22).text('Certificate of Completion', { align: 'center' });
  doc.moveDown();
  doc.fontSize(18).text(`This is to certify that`, { align: 'center' });
  doc.moveDown();
  doc.fontSize(26).text(req.session.user.name, { align: 'center' });
  doc.moveDown();
  doc.fontSize(18).text(`has successfully completed`, { align: 'center' });
  doc.moveDown();
  doc.fontSize(24).text(course.rows[0].title, { align: 'center' });
  doc.moveDown();
  doc.fontSize(12).text(`Certificate ID: ${cert.rows[0].certificate_code}`, { align: 'center' });
  doc.end();
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.listen(PORT, () => console.log(`${APP_NAME} running on port ${PORT}`));
