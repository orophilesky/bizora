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

- `NEXT_PUBLIC_API_URL`: FastAPI base URL used by the Next.js frontend.
- `FRONTEND_URL`: exact frontend origin allowed by FastAPI CORS.
- `OPENAI_API_KEY`: server-only Groq API key used by the FastAPI `/api/chat` endpoint.
- `OPENAI_MODEL`: Groq model name, for example `llama-3.3-70b-versatile`.

For production, set `NEXT_PUBLIC_API_URL` on the frontend host and
`FRONTEND_URL`, `OPENAI_API_KEY`, and `OPENAI_MODEL` on the FastAPI host.

Set `OPENAI_API_KEY` and `OPENAI_MODEL` in the FastAPI process environment.
Never prefix `OPENAI_API_KEY` with `NEXT_PUBLIC_`, because that would expose
the key to the browser.

## Validation

```bash
npm run lint
npm run build
py -3 evaluate.py
py -3 -m unittest test_extract.py
py -3 -m unittest test_gst_rules.py
```

The 48-case Python suite is an internal text-based test set, not a speech benchmark.
