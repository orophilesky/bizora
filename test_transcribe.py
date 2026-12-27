from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main


class TranscribeEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(main.app)
        main.VOICE_RATE_LIMITER.reset()

    def tearDown(self) -> None:
        main.app.dependency_overrides.clear()
        main.VOICE_RATE_LIMITER.reset()

    def test_transcribe_rejects_missing_firebase_token(self) -> None:
        response = self.client.post(
            "/api/transcribe",
            files={"file": ("recording.txt", b"audio", "text/plain")},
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
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }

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

    def test_transcribe_normalizes_content_types_and_matches_groq_extension(
        self,
    ) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }
        formats = {
            "audio/webm": "webm",
            "audio/mp4": "mp4",
            "audio/m4a": "m4a",
            "audio/x-m4a": "m4a",
            "audio/aac": "aac",
            "audio/ogg": "ogg",
            "audio/wav": "wav",
            "audio/mpeg": "mp3",
            "video/webm": "webm",
            "video/mp4": "mp4",
        }

        with (
            patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}),
            patch("main.OpenAI") as openai_class,
        ):
            openai_class.return_value.audio.transcriptions.create.return_value.text = (
                "test"
            )
            for content_type, extension in formats.items():
                with self.subTest(content_type=content_type):
                    main.VOICE_RATE_LIMITER.reset()
                    response = self.client.post(
                        "/api/transcribe",
                        files={
                            "file": (
                                "original-name.bin",
                                b"audio",
                                f"{content_type};codecs=opus",
                            )
                        },
                    )

                    self.assertEqual(response.status_code, 200)
                    kwargs = (
                        openai_class.return_value.audio.transcriptions.create.call_args
                        .kwargs
                    )
                    self.assertEqual(
                        kwargs["file"],
                        (f"recording.{extension}", b"audio", content_type),
                    )

    def test_transcribe_rejects_unsupported_format_without_echoing_content_type(
        self,
    ) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }

        response = self.client.post(
            "/api/transcribe",
            files={
                "file": (
                    "recording.bin",
                    b"audio",
                    "application/octet-stream; codecs=unknown",
                )
            },
        )

        self.assertEqual(response.status_code, 415)
        self.assertNotIn("application/octet-stream", response.text)

    def test_transcribe_rejects_audio_over_size_limit(self) -> None:
        main.app.dependency_overrides[main.verify_firebase_token] = lambda: {
            "uid": "test-user"
        }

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
