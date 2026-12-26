export const RECORDING_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
] as const;

const RECORDING_EXTENSIONS: Record<string, string> = {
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
};

export function selectSupportedRecordingMimeType(
  isTypeSupported: (mimeType: string) => boolean,
): string | undefined {
  return RECORDING_MIME_TYPES.find(isTypeSupported);
}

export function getRecordingExtension(mimeType: string): string | undefined {
  const normalizedType = mimeType.split(";", 1)[0].trim().toLowerCase();
  return RECORDING_EXTENSIONS[normalizedType];
}
