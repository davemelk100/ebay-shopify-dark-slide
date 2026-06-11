import { Pool } from 'pg'

const email = 'v0-refresh-test@example.com'
const password = 'TestPassw0rd!2026'
const pool = new Pool({ connectionString: process.env.DATABASE_URL })

// Allowlist the email so sign-up passes the invite gate.
await pool.query(
  'INSERT INTO "allowed_email" ("email") VALUES ($1) ON CONFLICT DO NOTHING',
  [email],
)
console.log('allowlisted:', email)

// Sign up via Better Auth so the password is hashed correctly.
const res = await fetch('http://localhost:3000/api/auth/sign-up/email', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Origin': 'http://localhost:3000' },
  body: JSON.stringify({ email, password, name: 'Refresh Test' }),
})
console.log('sign-up status:', res.status)
console.log('body:', (await res.text()).slice(0, 300))
await pool.end()
