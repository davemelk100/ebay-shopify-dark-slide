import pg from "pg"

const email = "reauth-test@example.com"
const password = "TestPassword123!"

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })

// 1) allowlist the email
await pool.query(
  `INSERT INTO allowed_email (email) VALUES ($1) ON CONFLICT (email) DO NOTHING`,
  [email],
).catch(async (e) => {
  // table/column name fallback
  console.log("allowlist insert note:", e.message)
})

// 2) sign up through the real endpoint so password hashing + session match the app
const res = await fetch("http://localhost:3000/api/auth/sign-up/email", {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: "https://preview.v0.app" },
  body: JSON.stringify({ email, password, name: "Reauth Test" }),
})
console.log("sign-up status:", res.status)
console.log("sign-up body:", await res.text())

await pool.end()
