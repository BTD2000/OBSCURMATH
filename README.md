# OBSCURMATH

Serve the repository with `python -m http.server 8000 --bind 127.0.0.1`. Open http://localhost:8000/.
The default backend is production, including on localhost. Before testing writes, inject
`window.OBSCURMATH_DEV_CONFIG` in the local page before bootstrap with environment,
authUrl, dataApiUrl and deleteAccountUrl pointing to an isolated Neon branch.
Never add secrets to browser scripts. The hosted deletion function also enforces the GitHub Pages origin.

## Verification

Run `node --test tests/*.mjs` on Node 22. Tests use mocks.
Set the Actions secret QA_DATABASE_URL to a limited database connection for the permission check.
Run it manually with `psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f database/check-permissions.sql`.

## Database and recovery

database/schema.sql is a fresh-install baseline for an empty public schema with Neon Auth,
auth.uid(), anonymous and authenticated roles already configured. It includes the December
grants and a system profile. Apply later migrations by date with psql and ON_ERROR_STOP.
Never run the baseline on an existing database. It contains no user content or Auth sessions.

Before changes create a Neon recovery branch and record the branch and timestamp.
For a separate content backup run `pg_dump -Fc -n public -f app.dump "$DATABASE_URL"`
using a direct connection. Store the dump privately outside the web root.
Restore with `pg_restore --exit-on-error --no-owner -d "$RESTORE_URL" app.dump`
only into an empty public schema with matching provider dependencies. Verify permissions,
row counts and login on an isolated branch before switching traffic. The public dump alone
does not restore Neon Auth users. Use a Neon restore branch for coordinated recovery.

If deletion reports dataTransferred, check the Auth user state before retrying.
The SQL preparation removes private content and is irreversible. Reauthenticate for retries.
Deploy neon-functions/deleteaccount separately from GitHub Pages.

## Practice

Contests offers three random problems and a one-hour timer saved in the current tab.
There is no submission deadline enforcement, scoring or leaderboard.
