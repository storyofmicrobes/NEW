require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

async function init() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS courses (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT,
      description TEXT,
      instructor TEXT,
      price NUMERIC DEFAULT 0,
      image_url TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id SERIAL PRIMARY KEY,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      video_url TEXT,
      note_url TEXT,
      content TEXT,
      lesson_order INTEGER DEFAULT 1,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      progress INTEGER DEFAULT 0,
      completed BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id SERIAL PRIMARY KEY,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      option_c TEXT NOT NULL,
      option_d TEXT NOT NULL,
      correct_option TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      score INTEGER DEFAULT 0,
      total INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id SERIAL PRIMARY KEY,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      deadline DATE
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER REFERENCES assignments(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      answer TEXT NOT NULL,
      grade TEXT,
      feedback TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      certificate_code TEXT UNIQUE NOT NULL,
      issued_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  const adminEmail = process.env.ADMIN_EMAIL || 'geneprosperabiotech@gmail.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin1234';
  const existingAdmin = await db.query('SELECT id FROM users WHERE email=$1', [adminEmail]);
  if (existingAdmin.rowCount === 0) {
    const hash = bcrypt.hashSync(adminPassword, 10);
    await db.query('INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,$4)', ['Administrator', adminEmail, hash, 'admin']);
    console.log('Admin created:', adminEmail);
  }

  const courseCount = await db.query('SELECT COUNT(*)::int AS count FROM courses');
  if (courseCount.rows[0].count === 0) {
    const c1 = await db.query(
      'INSERT INTO courses(title,category,description,instructor,price,image_url) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
      ['Molecular Biology Foundation', 'Biotechnology', 'DNA isolation, PCR, gel electrophoresis and result interpretation.', 'Gene Prospera Faculty', 0, '']
    );
    const c2 = await db.query(
      'INSERT INTO courses(title,category,description,instructor,price,image_url) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
      ['AI in Biotechnology', 'AI & Bioinformatics', 'Practical introduction to AI tools for biotechnology learners.', 'Gene Prospera Faculty', 0, '']
    );
    const courseId = c1.rows[0].id;
    await db.query('INSERT INTO lessons(course_id,title,video_url,note_url,content,lesson_order) VALUES($1,$2,$3,$4,$5,$6)', [courseId, 'Introduction to Molecular Biology', 'https://www.youtube.com/embed/dQw4w9WgXcQ', '', 'Welcome to the course. Replace this demo video with your own YouTube unlisted video.', 1]);
    await db.query('INSERT INTO lessons(course_id,title,video_url,note_url,content,lesson_order) VALUES($1,$2,$3,$4,$5,$6)', [courseId, 'DNA Isolation Basics', 'https://www.youtube.com/embed/dQw4w9WgXcQ', '', 'This lesson explains the principle of DNA isolation.', 2]);
    await db.query('INSERT INTO quizzes(course_id,question,option_a,option_b,option_c,option_d,correct_option) VALUES($1,$2,$3,$4,$5,$6,$7)', [courseId, 'Which technique is used to amplify DNA?', 'PCR', 'ELISA', 'Gram staining', 'Autoclaving', 'A']);
    await db.query('INSERT INTO assignments(course_id,title,description,deadline) VALUES($1,$2,$3,$4)', [courseId, 'PCR Workflow Assignment', 'Write the main steps of a PCR experiment.', null]);
  }

  console.log('Database initialized successfully.');
  process.exit(0);
}

init().catch(err => {
  console.error(err);
  process.exit(1);
});
