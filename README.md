# Bizora

Bizora is a guidance-only Udyam readiness application. It does not submit,
approve, certify, or make an official eligibility decision.

## Requirements

- Node.js and npm
- Python 3 with pip
- A Firebase project
- A FastAPI-compatible hosting provider for deployment

## Firebase setup

1. Create a Firebase project.
2. In **Authentication > Sign-in method**, enable:
   - Email/Password
   - Google
3. In **Authentication > Settings > Authorized domains**, add local and
   production frontend domains.
4. In **Project settings > General**, register a Web app and copy its Firebase
   configuration values.
5. In **Project settings > Service accounts**, generate a private key only if
   the FastAPI backend will verify Firebase ID tokens.

Never commit a Firebase service account JSON, private key, or other secret.
The service account JSON belongs only in the backend environment.

## Local development

Create `.env.local` in the project root. Use the variable names below and fill
them with values from your Firebase Web app configuration:

```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000

NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=
```

The `.env.local` file is ignored by Git. Do not add real secret values to
`.env.example` or this README.

Start the frontend:

```bash
npm install
npm run dev
```

Start the backend in a second terminal:

```bash
py -3 -m pip install -r requirements.txt
py -3 -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Set backend environment variables before starting FastAPI:

```env
FRONTEND_URL=http://localhost:3000
ENVIRONMENT=development
OPENAI_API_KEY=
OPENAI_MODEL=
FIREBASE_SERVICE_ACCOUNT_JSON=
```

The backend uses the `OPENAI_API_KEY` variable name for the Groq API key because
the Groq endpoint is OpenAI-compatible. `OPENAI_MODEL` is the Groq chat model
name. Do not add either value to the frontend.

`FIREBASE_SERVICE_ACCOUNT_JSON` must contain the complete downloaded service
account JSON as a server-only environment variable. It must not be prefixed
with `NEXT_PUBLIC_`, committed to Git, or placed in frontend environment files.

Local URLs:

- Frontend: http://localhost:3000
- Login: http://localhost:3000/login
- Protected demo: http://localhost:3000/app
- API docs: http://localhost:8000/docs

The `/app` route is protected in the browser with Firebase Authentication.
The frontend sends a Firebase ID token on every API request, and all FastAPI
endpoints require a valid Firebase ID token.

Chat and voice requests have per-user minute and daily limits: 10 chat and 5
voice requests per minute, plus 30 chat and 15 voice requests per 24 hours.
Chat messages are limited to 4,000 characters, and uploaded audio is limited to
10 MB.

## Environment variable reference

### Vercel frontend

Set:

- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` (optional)

`NEXT_PUBLIC_API_URL` should point to the deployed FastAPI backend.

### Render backend

Set:

- `FRONTEND_URL`: exact deployed frontend origin, used for CORS.
- `ENVIRONMENT`: set to `production` to disable `/docs`, `/redoc`, and
  `/openapi.json`.
- `OPENAI_API_KEY`: server-only API key.
- `OPENAI_MODEL`: server-only Groq model name.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: complete Firebase Admin service account JSON.

Do not add any `FIREBASE_SERVICE_ACCOUNT_JSON` or `OPENAI_API_KEY` value to
Vercel, because those are backend secrets.

## Security notes

- Never commit `.env.local`, downloaded service account JSON, private keys,
  API keys, passwords, or tokens.
- Use only `NEXT_PUBLIC_*` variables for values intentionally exposed to the
  browser.
- Keep `OPENAI_API_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` server-only.
- CORS accepts only the exact `FRONTEND_URL` origin.
- API errors return generic messages; sensitive provider error details are not
  returned to the browser or logged by Bizora.
- Firebase Web app configuration is client configuration, but service account
  credentials are secrets.
- Rotate any credential immediately if it is accidentally committed or shared.

## Data handling and rule verification

- Text and voice are sent to Groq for processing.
- Login data is stored by Firebase.
- Bizora does not intentionally store chat or facts in its own database.
- MSME limits should be checked against the Ministry of MSME's official
  [S.O. 1364(E), 21 March 2025 notification](https://msme.gov.in/sites/default/files/SO1364E.pdf).
- GST registration thresholds should be checked against the official
  [GST portal](https://www.gst.gov.in/) or a qualified CA. The app keeps the
  current normal-state values of ₹40 lakh for goods and ₹20 lakh for services,
  and asks for confirmation for special-category states.
- The app remains guidance only and does not submit, approve, certify, or make
  an official eligibility decision.

## Validation

```bash
npm run lint
npm run build
py -3 -m pytest -q
```

The Python tests cover extraction and GST rule behavior. They are not a speech
benchmark.
