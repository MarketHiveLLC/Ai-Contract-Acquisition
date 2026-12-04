# Cloud Run Firestore activation

## Runtime identity

The API runs as `ca-agent-runtime@contract-acquisition-agent.iam.gserviceaccount.com`. It has `roles/datastore.user` and read-only `roles/firebaseauth.viewer` in the `contract-acquisition-agent` project, with no user-managed key. Firestore access supports application data; Firebase Authentication Viewer supports the server's verified/revoked-token check. Do not reuse the Agent Search service account for application data.

The currently deployed API is `https://contract-acquisition-api-1015077809565.us-central1.run.app` in `us-central1`, with minimum instances set to zero and maximum instances set to two. It is publicly invokable at the infrastructure layer so the browser can reach it, but every protected business route independently requires a verified Firebase owner token.

Source builds run as `ca-agent-build@contract-acquisition-agent.iam.gserviceaccount.com`, with `roles/run.builder` and read-only access only to the Cloud Run-managed `run-sources-contract-acquisition-agent-us-central1` source bucket. It is separate from the API runtime.

## Required server environment

Configure these values only on the Cloud Run API service:

```text
PERSISTENCE_BACKEND=firestore
FIREBASE_PROJECT_ID=contract-acquisition-agent
FIREBASE_ADMIN_USE_APPLICATION_DEFAULT_CREDENTIALS=true
APP_OWNER_EMAIL=<the configured sole owner email>
WEB_ORIGIN=<the deployed web origin, or http://127.0.0.1:5173 for local web smoke tests>
WEB_ORIGINS=http://127.0.0.1:5173,https://contract-acquisition-agent.web.app
API_HOST=0.0.0.0
```

Cloud Run provides `PORT`; the API honors it automatically. Do not configure `GOOGLE_APPLICATION_CREDENTIALS`, Firebase Admin JSON, database URLs, or browser-exposed secrets on this service.

## Security and smoke checks

1. Keep Firestore browser rules deny-by-default; they are already deployed.
2. Attach the dedicated runtime identity to the Cloud Run service.
3. Confirm `/health` returns 200 and `/v1/integrations` reports `persistence.configuredBackend` as `firestore` and Firestore as `SERVER_READY`.
4. Sign in as the configured Firebase owner and verify the referral, opportunity queue, pipeline task, settings policy, and proposal workflows.
5. Confirm browser Firestore SDK reads and writes still fail, and that proposal responses never contain `internalHours`.

Do not enable public discovery sources, outbound Google actions, or Abacus.AI workflows as part of this activation.
