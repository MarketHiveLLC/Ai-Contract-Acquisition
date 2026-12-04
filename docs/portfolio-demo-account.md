# Portfolio demo account

The portfolio demonstration account is a Firebase Authentication email/password
identity designated by the public browser setting `VITE_DEMO_ACCOUNT_EMAIL`.
Its Firebase identity is required only to prevent anonymous visitors from
opening the demo; it is not an application authorization role.

## Isolation rules

- The demo account never satisfies `APP_OWNER_EMAIL` or
  `APP_SUPERADMIN_EMAILS` and has no server-side authorization.
- The web app recognizes that verified Firebase email and renders the local
  `DemoWorkspace` rather than the production workflow components.
- All companies, listings, values, contacts, scores, activities, and proposal
  states are plainly labelled synthetic. They are not live opportunities.
- The demo makes no protected API request. It cannot read or write Firestore,
  modify qualification policy, call discovery, call Abacus.AI, invoke an
  integration, send email, create a calendar event, or reach external sources.
- Demo interactions are stored in the current browser tab's `sessionStorage`
  only, with a four-hour expiry. Closing the browser session or expiring the
  demo resets all sample data. No database cleanup job is needed.

## Provisioning and recovery

Create the Firebase Authentication user for the configured email without
adding it to Cloud Run owner/superadmin environment variables. Require normal
Firebase email verification. Password resets use Firebase's standard email
flow; no password is stored by this application.

If the demo must be retired, disable or delete only that Firebase Auth user in
the Firebase console. No Firestore business data, roles, source evidence, or
audit records are associated with the account.
