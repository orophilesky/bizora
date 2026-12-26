# Bizora

Bizora is a guidance-only Udyam readiness demo. It does not submit, approve, certify,
or make an official eligibility decision.

## Local development

Terminal 1:

```bash
npm install
npm run dev
```

Terminal 2:

```bash
py -3 -m pip install -r requirements.txt
py -3 -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Open:

- Frontend: http://localhost:3000
- Demo: http://localhost:3000/app
- API docs: http://localhost:8000/docs

## Environment variables

Copy `.env.example` to `.env.local` for frontend development.

- `NEXT_PUBLIC_API_URL`: FastAPI base URL. Use `http://localhost:8000` locally.
- `CORS_ORIGINS`: comma-separated frontend origins allowed by FastAPI.

For production, set `NEXT_PUBLIC_API_URL` in Vercel and `CORS_ORIGINS` on the
FastAPI host.

## Validation

```bash
npm run lint
npm run build
py -3 evaluate.py
```

The 48-case Python suite is an internal text-based test set, not a speech benchmark.
