import assert from "node:assert/strict";
import test from "node:test";

import {
  getRecordingExtension,
  selectSupportedRecordingMimeType,
} from "./audioRecorder.ts";

test("Android Chrome selects Opus WebM", () => {
  const selected = selectSupportedRecordingMimeType(
    (mimeType) => mimeType === "audio/webm;codecs=opus",
  );

  assert.equal(selected, "audio/webm;codecs=opus");
});

test("iPhone Safari selects MP4 instead of WebM", () => {
  const selected = selectSupportedRecordingMimeType(
    (mimeType) => mimeType === "audio/mp4",
  );

  assert.equal(selected, "audio/mp4");
});

test("recording filename extension follows the actual MIME type", () => {
  assert.equal(
    getRecordingExtension("audio/webm;codecs=opus"),
    "webm",
  );
  assert.equal(getRecordingExtension("audio/mp4"), "mp4");
  assert.equal(getRecordingExtension("audio/x-m4a"), "m4a");
  assert.equal(getRecordingExtension("video/mp4"), "mp4");
});

test("raw AAC is not selected for recording", () => {
  const selected = selectSupportedRecordingMimeType(
    (mimeType) => mimeType === "audio/aac",
  );

  assert.equal(selected, undefined);
});
