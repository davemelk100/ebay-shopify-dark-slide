# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: auth.spec.ts >> Auth gate >> redirects unauthenticated users from the dashboard to sign-in
- Location: tests/e2e/auth.spec.ts:9:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Sign In', { exact: true })
Expected: visible
Error: strict mode violation: getByText('Sign In', { exact: true }) resolved to 2 elements:
    1) <div data-slot="card-title" class="leading-none font-semibold">Sign In</div> aka locator('div').filter({ hasText: /^Sign In$/ })
    2) <button type="submit" data-slot="button" class="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive bg-primary tex…>Sign In</button> aka getByRole('button', { name: 'Sign In' })

Call log:
  - Expect "toBeVisible" with timeout 5000ms
  - waiting for getByText('Sign In', { exact: true })

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - main [ref=e2]:
    - generic [ref=e3]:
      - generic [ref=e4]:
        - generic [ref=e5]: Sign In
        - generic [ref=e6]: Enter your credentials to access your account
      - generic [ref=e7]:
        - generic [ref=e8]:
          - generic [ref=e9]:
            - generic [ref=e10]: Email
            - textbox "Email" [ref=e11]:
              - /placeholder: you@example.com
          - generic [ref=e12]:
            - generic [ref=e13]: Password
            - textbox "Password" [ref=e14]:
              - /placeholder: "********"
          - button "Sign In" [ref=e15]
        - paragraph [ref=e17]:
          - text: Don't have an account?
          - link "Sign up" [ref=e18] [cursor=pointer]:
            - /url: /sign-up
  - alert [ref=e19]
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test'
  2  | 
  3  | // These specs exercise the real auth gate and sign-in UI. They do not require
  4  | // valid credentials — they assert routing/redirect behavior and that the form
  5  | // renders and validates. A full "happy path" login is included but skipped by
  6  | // default; set E2E_TEST_EMAIL / E2E_TEST_PASSWORD to enable it.
  7  | 
  8  | test.describe('Auth gate', () => {
  9  |   test('redirects unauthenticated users from the dashboard to sign-in', async ({ page }) => {
  10 |     await page.goto('/')
  11 |     await expect(page).toHaveURL(/\/sign-in/)
> 12 |     await expect(page.getByText('Sign In', { exact: true })).toBeVisible()
     |                                                              ^ Error: expect(locator).toBeVisible() failed
  13 |   })
  14 | 
  15 |   test('renders the sign-in form with email and password fields', async ({ page }) => {
  16 |     await page.goto('/sign-in')
  17 |     await expect(page.getByLabel('Email')).toBeVisible()
  18 |     await expect(page.getByLabel('Password')).toBeVisible()
  19 |     await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
  20 |   })
  21 | 
  22 |   test('navigates to sign-up from the sign-in page', async ({ page }) => {
  23 |     await page.goto('/sign-in')
  24 |     await page.getByRole('link', { name: 'Sign up' }).click()
  25 |     await expect(page).toHaveURL(/\/sign-up/)
  26 |     await expect(page.getByRole('button', { name: 'Sign Up' })).toBeVisible()
  27 |     await expect(page.getByLabel('Name')).toBeVisible()
  28 |   })
  29 | 
  30 |   test('shows an error for invalid credentials', async ({ page }) => {
  31 |     await page.goto('/sign-in')
  32 |     await page.getByLabel('Email').fill('nobody@example.com')
  33 |     await page.getByLabel('Password').fill('wrong-password-123')
  34 |     await page.getByRole('button', { name: 'Sign In' }).click()
  35 |     // Better Auth returns an error message rendered in the form.
  36 |     await expect(page.getByText(/failed|invalid|incorrect/i)).toBeVisible({ timeout: 10_000 })
  37 |   })
  38 | })
  39 | 
  40 | test.describe('Authenticated dashboard', () => {
  41 |   const email = process.env.E2E_TEST_EMAIL
  42 |   const password = process.env.E2E_TEST_PASSWORD
  43 | 
  44 |   test.skip(!email || !password, 'Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run the login happy path')
  45 | 
  46 |   test('logs in and lands on the dashboard', async ({ page }) => {
  47 |     await page.goto('/sign-in')
  48 |     await page.getByLabel('Email').fill(email!)
  49 |     await page.getByLabel('Password').fill(password!)
  50 |     await page.getByRole('button', { name: 'Sign In' }).click()
  51 | 
  52 |     await expect(page).toHaveURL(/\/$|\/dashboard/)
  53 |     // The dashboard renders tabbed sections; assert a stable landmark is present.
  54 |     await expect(page.getByRole('tablist')).toBeVisible({ timeout: 15_000 })
  55 |   })
  56 | })
  57 | 
```