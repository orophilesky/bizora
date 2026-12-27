from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

import main


class SecurityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(main.app)
        main.CHAT_RATE_LIMITER.reset()
        main.VOICE_RATE_LIMITER.reset()
        main.CHAT_DAILY_LIMITER.reset()
        main.VOICE_DAILY_LIMITER.reset()

    def tearDown(self) -> None:
        main.app.dependency_overrides.clear()
        main.CHAT_RATE_LIMITER.reset()
        main.VOICE_RATE_LIMITER.reset()
        main.CHAT_DAILY_LIMITER.reset()
        main.VOICE_DAILY_LIMITER.reset()

    def test_all_api_endpoints_require_firebase_token(self) -> None:
        requests = [
            ("parse", {"text": "turnover 5 crore"}),
            ("evaluate", {"facts": {"turnover_cr": 5}}),
            ("chat", {"text": "turnover kya hai"}),
        ]
        for endpoint, body in requests:
            with self.subTest(endpoint=endpoint):
                response = self.client.post(f"/api/{endpoint}", json=body)
                self.assertEqual(response.status_code, 401)

        response = self.client.post(
            "/api/transcribe",
            files={"file": ("recording.webm", b"audio", "audio/webm")},
        )
        self.assertEqual(response.status_code, 401)

    def test_message_length_is_limited(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }
        response = self.client.post(
            "/api/chat",
            json={"text": "x" * (main.MAX_MESSAGE_CHARS + 1)},
        )

        self.assertEqual(response.status_code, 422)

    def test_chat_rate_limit_is_per_user(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "first-user"
        }
        reply = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="ok"),
                )
            ]
        )

        with (
            patch.dict("os.environ", {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_MODEL": "test-model",
            }),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.chat.completions.create.return_value = reply
            for _ in range(main.CHAT_RATE_LIMIT):
                response = self.client.post(
                    "/api/chat",
                    json={"text": "turnover kya hai"},
                )
                self.assertEqual(response.status_code, 200)

            blocked = self.client.post(
                "/api/chat",
                json={"text": "turnover kya hai"},
            )
            self.assertEqual(blocked.status_code, 429)

            main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
                "uid": "second-user"
            }
            allowed = self.client.post(
                "/api/chat",
                json={"text": "turnover kya hai"},
            )
            self.assertEqual(allowed.status_code, 200)

    def test_voice_rate_limit_is_per_user(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "voice-user"
        }

        with (
            patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.audio.transcriptions.create.return_value.text = (
                "test"
            )
            for _ in range(main.VOICE_RATE_LIMIT):
                response = self.client.post(
                    "/api/transcribe",
                    files={
                        "file": (
                            "recording.webm",
                            b"audio",
                            "audio/webm",
                        )
                    },
                )
                self.assertEqual(response.status_code, 200)

            blocked = self.client.post(
                "/api/transcribe",
                files={
                    "file": (
                        "recording.webm",
                        b"audio",
                        "audio/webm",
                    )
                },
            )
            self.assertEqual(blocked.status_code, 429)

    def test_chat_daily_limit_is_per_user(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "daily-chat-user"
        }
        reply = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="ok"),
                )
            ]
        )

        with (
            patch.dict("os.environ", {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_MODEL": "test-model",
            }),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.chat.completions.create.return_value = reply
            for _ in range(main.CHAT_DAILY_LIMIT):
                main.CHAT_RATE_LIMITER.reset()
                response = self.client.post(
                    "/api/chat",
                    json={"text": "turnover kya hai"},
                )
                self.assertEqual(response.status_code, 200)

            blocked = self.client.post(
                "/api/chat",
                json={"text": "turnover kya hai"},
            )

        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(
            blocked.json()["detail"],
            "Aaj ki chat limit khatam ho gayi. Kal phir try karein.",
        )

    def test_voice_daily_limit_is_per_user(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "daily-voice-user"
        }

        with (
            patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.audio.transcriptions.create.return_value.text = (
                "test"
            )
            for _ in range(main.VOICE_DAILY_LIMIT):
                main.VOICE_RATE_LIMITER.reset()
                response = self.client.post(
                    "/api/transcribe",
                    files={
                        "file": (
                            "recording.webm",
                            b"audio",
                            "audio/webm",
                        )
                    },
                )
                self.assertEqual(response.status_code, 200)

            blocked = self.client.post(
                "/api/transcribe",
                files={
                    "file": (
                        "recording.webm",
                        b"audio",
                        "audio/webm",
                    )
                },
            )

        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(
            blocked.json()["detail"],
            "Aaj ki voice limit khatam ho gayi. Kal phir try karein.",
        )

    def test_chat_uses_backend_deterministic_pack(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }
        reply = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="ok"),
                )
            ]
        )
        deterministic_pack = {
            "category": "Micro",
            "requirements": [{"key": "gst", "status": "Not applicable"}],
        }

        with (
            patch.dict("os.environ", {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_MODEL": "test-model",
            }),
            patch("main.evaluate", return_value=deterministic_pack),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.chat.completions.create.return_value = reply
            response = self.client.post(
                "/api/chat",
                json={"text": "turnover kya hai", "current_facts": {}},
            )

        self.assertEqual(response.status_code, 200)
        messages = openai_class.return_value.chat.completions.create.call_args.kwargs[
            "messages"
        ]
        deterministic_context = next(
            message["content"]
            for message in messages
            if message["content"].startswith("Deterministic backend pack:")
        )
        self.assertIn("Micro", deterministic_context)

    def test_groq_error_does_not_return_sensitive_detail(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }

        with (
            patch.dict("os.environ", {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_MODEL": "test-model",
            }),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.chat.completions.create.side_effect = (
                main.OpenAIError("private user text")
            )
            response = self.client.post(
                "/api/chat",
                json={"text": "private user text"},
            )

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["detail"], "LLM request failed.")
        self.assertNotIn("private", response.text)

    def test_production_app_disables_docs_and_uses_exact_cors_origin(self) -> None:
        production_app = main.create_app(
            environment="production",
            frontend_origin="https://app.example.com/",
        )

        self.assertIsNone(production_app.docs_url)
        self.assertIsNone(production_app.redoc_url)
        self.assertIsNone(production_app.openapi_url)
        cors_middleware = next(
            middleware
            for middleware in production_app.user_middleware
            if middleware.cls.__name__ == "CORSMiddleware"
        )
        self.assertEqual(
            cors_middleware.kwargs["allow_origins"],
            ["https://app.example.com"],
        )


if __name__ == "__main__":
    unittest.main()
