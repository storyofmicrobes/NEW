# EduTech LMS - PostgreSQL Render Ready

This LMS avoids `better-sqlite3`, so it does not face the Node 26 native build issue. It uses PostgreSQL, suitable for Supabase/Neon/Render PostgreSQL.

## Features
- Admin login
- Student registration/login
- Course dashboard
- Course creation by admin
- Lesson creation by admin
- YouTube embed video lessons
- Quiz system
- Assignment submission
- Progress tracking
- PDF certificate download

## Local/Render Setup
1. Create a free PostgreSQL database in Supabase or Neon.
2. Copy the connection string.
3. Add environment variables:
   - DATABASE_URL
   - SESSION_SECRET
   - ADMIN_EMAIL
   - ADMIN_PASSWORD
   - APP_NAME
4. Build command: `npm install && npm run init-db`
5. Start command: `npm start`

## Admin Login
Default if environment variables are set:
- geneprosperabiotech@gmail.com
- admin1234
