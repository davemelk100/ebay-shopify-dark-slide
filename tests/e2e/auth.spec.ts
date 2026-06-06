import { test, expect } from '@playwright/test'

// These specs exercise the real auth gate and sign-in UI. They do not require
// valid credentials — they assert routing/redirect behavior and that the form
// renders and validates. A full "happy path" login is included but skipped by
// default; set E2E_TEST_EMAIL / E2E_TEST_PASSWORD to enable it.

test.describe('Auth gate', () => {
  test('redirects unauthenticated users from the dashboard to sign-in', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/sign-in/)
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
  })

  test('renders the sign-in form with email and password fields', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByLabel('Password')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
  })

  test('navigates to sign-up from the sign-in page', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByRole('link', { name: 'Sign up' }).click()
    await expect(page).toHaveURL(/\/sign-up/)
    await expect(page.getByRole('button', { name: 'Sign Up' })).toBeVisible()
    await expect(page.getByLabel('Name')).toBeVisible()
  })

  test('shows an error for invalid credentials', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel('Email').fill('nobody@example.com')
    await page.getByLabel('Password').fill('wrong-password-123')
    await page.getByRole('button', { name: 'Sign In' }).click()
    // Better Auth returns an error message rendered in the form.
    await expect(page.getByText(/failed|invalid|incorrect/i)).toBeVisible({ timeout: 10_000 })
  })
})

test.describe('Authenticated dashboard', () => {
  const email = process.env.E2E_TEST_EMAIL
  const password = process.env.E2E_TEST_PASSWORD

  test.skip(!email || !password, 'Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run the login happy path')

  test('logs in and lands on the dashboard', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel('Email').fill(email!)
    await page.getByLabel('Password').fill(password!)
    await page.getByRole('button', { name: 'Sign In' }).click()

    await expect(page).toHaveURL(/\/$|\/dashboard/)
    // The dashboard renders tabbed sections; assert a stable landmark is present.
    await expect(page.getByRole('tablist')).toBeVisible({ timeout: 15_000 })
  })
})
