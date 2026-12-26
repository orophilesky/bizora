from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main


class TranscribeEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        main.app.dependency_overrides.clear()

    def test_transcribe_requires_firebase_token(self) -> None:
        response = self.client.post(
            "/api/transcribe",
            files={"file": ("recording.webm", b"audio", "audio/webm")},
        )

        self.assertEqual(response.status_code, 401)

    def test_firebase_verifier_rejects_anonymous_tokens(self) -> None:
        with (
            patch("main.initialize_firebase"),
            patch(
                "main.firebase_auth.verify_id_token",
                return_value={
                    "uid": "anonymous-user",
                    "firebase": {"sign_in_provider": "anonymous"},
                },
            ),
        ):
            with self.assertRaises(HTTPException) as caught:
                main.verify_firebase_token("Bearer anonymous-token")

        self.assertEqual(caught.exception.status_code, 403)

    def test_firebase_verifier_accepts_google_tokens(self) -> None:
        decoded_token = {
            "uid": "google-user",
            "firebase": {"sign_in_provider": "google.com"},
        }
        with (
            patch("main.initialize_firebase"),
            patch(
                "main.firebase_auth.verify_id_token",
                return_value=decoded_token,
            ),
        ):
            result = main.verify_firebase_token("Bearer google-token")

        self.assertIs(result, decoded_token)

    def test_transcribe_uses_groq_whisper_with_business_prompt(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {}

        with (
            patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.audio.transcriptions.create.return_value.text = (
                "mera turnover 12 crore hai"
            )
            response = self.client.post(
                "/api/transcribe",
                files={"file": ("recording.webm", b"audio", "audio/webm")},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"transcript": "mera turnover 12 crore hai"},
        )
        kwargs = openai_class.return_value.audio.transcriptions.create.call_args.kwargs
        self.assertEqual(kwargs["model"], "whisper-large-v3")
        self.assertEqual(kwargs["language"], "hi")
        self.assertIn("Roman Hinglish", kwargs["prompt"])
        self.assertIn("Udyam", kwargs["prompt"])
        self.assertIn("kirana", kwargs["prompt"])

    def test_transcribe_rejects_audio_over_size_limit(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {}

        with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}):
            response = self.client.post(
                "/api/transcribe",
                files={
                    "file": (
                        "recording.webm",
                        b"x" * (main.MAX_AUDIO_BYTES + 1),
                        "audio/webm",
                    )
                },
            )

        self.assertEqual(response.status_code, 413)


if __name__ == "__main__":
    unittest.main()
