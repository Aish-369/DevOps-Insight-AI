import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    console.error("[BROWSER_PAGE_ERROR]", error.stack ?? error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      console.error("[BROWSER_CONSOLE_ERROR]", message.text());
    }
  });
  page.on("requestfailed", (request) => {
    console.error("[BROWSER_REQUEST_FAILED]", request.method(), request.url(), request.failure()?.errorText ?? "unknown");
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      console.error("[BROWSER_HTTP_ERROR]", response.status(), response.url());
    }
  });
});

test("an unauthenticated visitor is redirected from protected routes to sign in", async ({ page }) => {
  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\/login\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/dashboard");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("login provider errors are shown and the submit button recovers", async ({ page }) => {
  await page.route("**/auth/v1/token?grant_type=password", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        code: "invalid_credentials",
        message: "Invalid login credentials",
      }),
    });
  });

  await page.goto("/login");
  await page.getByLabel("Email address").fill("test@example.com");
  await page.getByLabel("Password", { exact: true }).fill("IncorrectPassword123!");
  const submit = page.getByRole("button", { name: "Sign in" });
  await submit.click();

  await expect(page.getByRole("alert")).toContainText("Invalid login credentials");
  await expect(submit).toBeEnabled();
});

test("signup client validation prevents mismatched passwords from reaching Supabase", async ({ page }) => {
  let signupRequestCount = 0;
  await page.route("**/auth/v1/signup*", async (route) => {
    signupRequestCount += 1;
    await route.continue();
  });

  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Test User");
  await page.getByLabel("Email address").fill("test@example.com");
  await page.getByLabel("Password", { exact: true }).fill("StrongPassword123!");
  await page.getByLabel("Confirm password").fill("DifferentPassword123!");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("alert")).toContainText("Passwords do not match");
  expect(signupRequestCount).toBe(0);
});

test("signup provider errors are shown and the submit button recovers", async ({ page }) => {
  await page.route("**/auth/v1/signup*", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        code: "user_already_exists",
        message: "User already registered",
      }),
    });
  });

  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Test User");
  await page.getByLabel("Email address").fill("existing@example.com");
  await page.getByLabel("Password", { exact: true }).fill("StrongPassword123!");
  await page.getByLabel("Confirm password").fill("StrongPassword123!");
  const submit = page.getByRole("button", { name: "Create account" });
  await submit.click();

  await expect(page.getByRole("alert")).toContainText("Unable to create an account with those details");
  await expect(submit).toBeEnabled();
});

test("forgot password submits a same-origin reset redirect and uses a generic response", async ({ page }) => {
  let requestedRedirect = "";
  await page.route("**/auth/v1/recover*", async (route) => {
    requestedRedirect = new URL(route.request().url()).searchParams.get("redirect_to") ?? "";
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill("person@example.com");
  await page.getByRole("button", { name: "Send reset instructions" }).click();

  await expect(page.getByRole("status")).toContainText("If an account exists");
  expect(requestedRedirect).toBe("http://127.0.0.1:4173/reset-password");
});

test("an auth callback provider denial displays a safe error and does not redirect externally", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&error_description=Cancelled&next=https%3A%2F%2Fevil.example");
  await expect(page.getByRole("heading", { name: "Sign-in could not be completed" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Please sign in again");
  await expect(page).toHaveURL(new RegExp("auth/callback"));
});

test("GitHub App callback parameters survive the required sign-in step", async ({ page }) => {
  const state = "a".repeat(64);
  const callback = "/integrations/github/callback?installation_id=12345&setup_action=install&state=" + state;

  await page.goto(callback);
  await expect(page.getByRole("heading", { name: "Sign in to finish connecting" })).toBeVisible();
  await page.getByRole("link", { name: "Sign in and continue" }).click();

  await expect(page).toHaveURL(/\/login\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe(callback);
});

test("an expired password recovery link cannot open the password update form", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "Reset link unavailable" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Request a new reset link" })).toHaveAttribute("href", "/forgot-password");
});

test("account settings remains protected for signed-out visitors", async ({ page }) => {
  await page.goto("/settings/account");
  await expect(page).toHaveURL(/\/login\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/settings/account");
});

test("signup uses the same-origin PKCE callback for email confirmation", async ({ page }) => {
  let signupRedirect = "";
  await page.route("**/auth/v1/signup*", async (route) => {
    signupRedirect = new URL(route.request().url()).searchParams.get("redirect_to") ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "test-user-id",
        aud: "authenticated",
        role: "authenticated",
        email: "new@example.com",
        app_metadata: { provider: "email", providers: ["email"] },
        user_metadata: { full_name: "Test User" },
        identities: [],
        created_at: "2026-01-01T00:00:00.000Z",
      }),
    });
  });

  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Test User");
  await page.getByLabel("Email address").fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("StrongPassword123!");
  await page.getByLabel("Confirm password").fill("StrongPassword123!");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("status")).toContainText("If this address can be registered");
  expect(signupRedirect).toBe("http://127.0.0.1:4173/auth/callback");
});


test("new workspace monitoring routes remain protected when signed out", async ({ page }) => {
  for (const route of ["/teams", "/integrations", "/workflow-runs", "/settings/alerts"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(route);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  }
});

test("invalid workspace invitation token is rejected before any membership change", async ({ page }) => {
  await page.goto("/accept-invitation?token=not-a-valid-token");
  await expect(page.getByRole("alert")).toContainText("invitation link is invalid");
  await expect(page.getByRole("link", { name: "Return to sign in" })).toBeVisible();
});


test("successful email sign-in keeps the persisted session and opens the requested activity route", async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: "auth-smoke-user",
    aud: "authenticated",
    role: "authenticated",
    email: "activity-smoke@example.com",
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [],
    created_at: new Date().toISOString(),
  };
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    aud: "authenticated",
    role: "authenticated",
    exp: now + 3600,
    iat: now,
  })).toString("base64url");
  const accessToken = header + "." + payload + ".test-signature";

  await page.route("**/auth/v1/token?grant_type=password", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: accessToken,
        token_type: "bearer",
        expires_in: 3600,
        expires_at: now + 3600,
        refresh_token: "auth-smoke-refresh-token",
        user,
      }),
    });
  });

  await page.goto("/login?next=%2Factivity");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("ValidSmokePassword123!");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(new RegExp("/activity$"));
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);

  // A full reload must still recognize the persisted Supabase session.
  await page.reload();
  await expect(page).toHaveURL(new RegExp("/activity$"));
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
});


test("authenticated dashboard navigation to Activity does not lose the persisted session", async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: "auth-navigation-user",
    aud: "authenticated",
    role: "authenticated",
    email: "navigation-smoke@example.com",
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Navigation Test" },
    identities: [],
    created_at: new Date().toISOString(),
  };
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    aud: "authenticated",
    role: "authenticated",
    exp: now + 3600,
    iat: now,
  })).toString("base64url");
  const accessToken = header + "." + payload + ".test-signature";

  await page.route("**/auth/v1/token?grant_type=password", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: accessToken,
        token_type: "bearer",
        expires_in: 3600,
        expires_at: now + 3600,
        refresh_token: "auth-navigation-refresh-token",
        user,
      }),
    });
  });
  await page.route("**/auth/v1/user", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
  });

  await page.goto("/login?next=%2Fdashboard");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("ValidSmokePassword123!");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(new RegExp("/dashboard$"));
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();

  // This unmounts the dashboard guard and mounts a fresh guard for Activity,
  // matching the user's reported in-app navigation failure.
  await page.getByRole("link", { name: "Activity Audit" }).click();
  await expect(page).toHaveURL(new RegExp("/activity$"));
  await expect(page.getByRole("heading", { name: "Activity Audit" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
});
