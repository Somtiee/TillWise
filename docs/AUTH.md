# Authentication & onboarding

TILLWISE uses **WorkOS AuthKit** as its production identity provider. The primary sign-in
experience is _Continue with Google_. AuthKit's hosted page is configured with Google OAuth and
nothing else, so a visitor sees Google and nothing else.

Identity enters the application in exactly one place (`src/auth/session.ts`) and every page and
API route builds its `Ctx` from there. A client-supplied user or business id is never trusted.

## What is where

| Path | Responsibility |
|---|---|
| `src/auth/provider.ts` | WorkOS adapter and a dev stub, selected by env vars |
| `src/auth/session.ts` | `getIdentity`, `requireIdentity`, `getCtx`, `getAccount` |
| `middleware.ts` | Keeps the WorkOS session cookie fresh. No gating lives here |
| `src/app/welcome/page.tsx` | Public sign-in screen with the Google button |
| `src/app/callback/route.ts` | OAuth callback; `handleAuth` writes the sealed session cookie |
| `src/app/api/auth/signout/route.ts` | POST → `signOut()` → cookie cleared → redirect |
| `src/app/onboarding/*` | Multi-step business setup for first-time users |
| `src/app/api/onboarding/route.ts` | Validated server submission; creates the business and pins the cookie |

## Security

- **Server-side validation.** Every page calls `getCtx()`, which reads the sealed cookie, matches
  it against the user's own memberships, and only then builds a context. The cookie's business id
  is cross-checked on every request, so a tampered `tw_business` cookie points at nothing.
- **Row-level security.** The runtime database role (`tillwise_app`) can only see rows whose
  `business_id` matches the connection's `app.business_id` setting, which is set inside each
  transaction from the context. A forged URL or API payload cannot reach another business's rows.
- **HttpOnly, SameSite=Lax cookies.** WorkOS seals its session cookie; TILLWISE's `tw_business`
  cookie is also http-only and marked Secure in production. Same-site lax plus the JSON
  content-type check inside `/api/commands`, `/api/queries` and `/api/onboarding` makes
  cross-site POSTs preflight, which blocks CSRF.
- **No Gmail permissions.** Google sign-in only identifies the person. AuthKit requests no
  scope beyond the basic profile. Gmail, Calendar, Drive and the rest stay untouched.
- **Secrets stay on the server.** Only `NEXT_PUBLIC_WORKOS_REDIRECT_URI` reaches the browser
  bundle; `WORKOS_API_KEY`, `WORKOS_COOKIE_PASSWORD` and the cookie itself never leave the server.

## Development

Set `AUTH_MODE=dev` and `DEV_USER_EMAIL=you@example.test` in `.env`. The dev stub signs every
request in as that address. The stub `throw`s at module load if `NODE_ENV=production` and
`AUTH_MODE=dev` ever appear together, so a forgotten switch cannot slip into a deployed image.

## Setting up WorkOS for production

1. **Create a WorkOS account** at <https://workos.com> and open your Default project.
2. **Copy the keys.** WorkOS → API Keys. Put them in your environment:
   ```sh
   WORKOS_CLIENT_ID=client_…
   WORKOS_API_KEY=sk_…
   WORKOS_COOKIE_PASSWORD=<at least 32 random bytes, base64>
   NEXT_PUBLIC_WORKOS_REDIRECT_URI=https://yourdomain.example/callback
   APP_URL=https://yourdomain.example   # required in production
   ```
   A quick cookie password: `openssl rand -base64 32`.
3. **Enable Google OAuth.** WorkOS → Authentication → Social → Google. Click "Set up with WorkOS"
   for the development connection, or paste your own Google Cloud OAuth client ID and secret for
   production. Follow Google's checklist: OAuth consent screen, `openid email profile` scopes,
   production verification if needed.
4. **Set redirect URIs.** WorkOS → Redirects. Add `https://yourdomain.example/callback` and
   `http://localhost:3000/callback` for local testing. The dashboard rejects anything that does
   not match exactly, including trailing slashes. Under Sign-out URIs add `https://yourdomain.example/welcome`.
   `APP_URL` must be the public address: every sign-in and sign-out redirect is built from it.
5. **Pick the sign-in page.** WorkOS → Authentication → Settings → "Sign-in page" → _Use AuthKit_.
   This gives us the hosted page which shows the Google button.
6. **Remove `AUTH_MODE` from the production env.** The dev stub is never allowed to run there, but
   leaving it set would stop the WorkOS code path from being chosen even in a build that otherwise
   has keys — the stub wins.

Visit `/welcome`. "Continue with Google" opens the AuthKit page; a successful sign-in lands on
`/callback`, which writes the sealed session cookie and sends the user to `/` (or
`/onboarding` if they have no business yet).

## WorkOS prize eligibility

The Hack-mas rules change over time. Before claiming WorkOS eligibility, check the prize page and
the partner's page — we rely on AuthKit for sign-in; a connector-based integration is a
separate step on the WorkOS roadmap and should not be implied.

## Testing matrix

The flows covered by `tests/auth.test.ts` and the manual checks that back them:

| Flow | What is verified |
|---|---|
| New Google user | `upsertUser` → row created, membership absent, redirect to `/onboarding` |
| Onboarding completion | `POST /api/onboarding` → business + membership + `tw_business` cookie |
| Returning user | `getCtx` reads the cookie, matches it to a membership, loads the overview |
| Protected routes | `(app)/*` pages redirect to `/welcome` without a session |
| Cross-business access | `tw_business` set to another business's id → page redirects to onboarding (membership list ignores it); RLS refuses writes |
| Session persistence | WorkOS session cookie survives restart; `middleware.ts` refreshes it before expiry |
| Logout | `POST /api/auth/signout` → cookie cleared → `/welcome` |
| Account recovery | WorkOS handles email verification and password reset from its hosted UI; see WorkOS docs |

## Team invitations

Owners invite managers and staff from Settings → Team. The flow writes a `sending` row in `invitations`, calls WorkOS User Management (`sendInvitation`, into the business's WorkOS organization, which is created lazily by `ensureOrganization` using `getOrganizationByExternalId(business.id)`), and finishes the row to `sent` with the WorkOS invitation id, or to `failed` with the error. A second invitation to the same address takes the place of the first: the earlier row becomes `revoked` and its WorkOS invitation is revoked before the new one is sent.

The invited person signs in through the link in the email, or in the usual way. Open invitations to their address are then shown on the onboarding page, or on the overview for someone who already has a business. `app_invitations_for(user)` is the one way to fetch them. It matches the address WorkOS gave, never one typed into TILLWISE, and only when WorkOS says that address is verified. Accepting makes sure WorkOS agrees (`settleInvitation`) and then creates the membership (`joinBusiness`). Nobody can join as owner: the `invitations` table refuses the role, and `joinBusiness` checks again. Decline writes `declined` and revokes the WorkOS invitation.

For the link in the email to work, set **Initiate login URI** in the WorkOS dashboard (Redirects) to `https://<your address>/api/auth/sign-in`.

Removing a member is a soft delete (`removed_at`). The RLS policy for `memberships` and `businesses` excludes removed rows from what the signed-in person sees, so a later invite can go through without conflict. What the member recorded stays, so the activity log still names them.

Server-side checks run on every query and command: `requireAccess` reads `operations.ts`'s operation name, looks up the ability in `src/core/permissions.ts`, and refuses anything the role or the per-member permission does not cover. Hiding a button is only cosmetic.
