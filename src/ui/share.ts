/** Getting files out of the app: the share sheet where there is one (iPhone), a download otherwise. */

const EXTENSIONS: Record<string, string> = {
  "audio/wav": "wav",
  "audio/wave": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "image/png": "png",
};

/** MIME type of a picked file; iPhone sometimes leaves `type` empty, so fall back to the extension. */
export function mimeTypeForFile(name: string, type: string): string {
  if (type !== "") return type;
  const extension = name.split(".").pop()!.toLowerCase();
  const match = Object.entries(EXTENSIONS).find(([mime, ext]) => ext === extension && mime.startsWith("audio/"));
  if (match === undefined) throw new Error(`"${name}" is not a supported audio file`);
  return match[0];
}

/** A file name without its extension: "Birds.m4a" -> "Birds". */
export function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** File extension for a MIME type such as "audio/webm;codecs=opus". */
export function fileExtension(mimeType: string): string {
  const base = mimeType.split(";")[0]!.trim().toLowerCase();
  const extension = EXTENSIONS[base];
  if (extension === undefined) throw new Error(`No file extension known for ${mimeType}`);
  return extension;
}

/** A file name safe on every platform, from free text such as a recording's name. */
export function safeFileName(text: string): string {
  const cleaned = text
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (cleaned.length === 0) throw new Error("File name is empty after removing unsafe characters");
  return cleaned;
}

/** "2026-12-20 10-53-04", for names of recordings that have no name of their own. */
export function timestampName(timestamp: number): string {
  const date = new Date(timestamp);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Opens the share sheet with `files`, or downloads them when the browser cannot share files.
 * Call it straight from a tap: iPhone only opens the share sheet inside a user gesture.
 */
export async function shareFiles(files: File[], title: string): Promise<void> {
  if (navigator.canShare !== undefined && navigator.canShare({ files })) {
    // Closing the share sheet rejects with AbortError: that is the user's choice, not a failure.
    await navigator.share({ files, title }).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
    });
    return;
  }
  files.forEach(download);
}

/** Converts a data: URL to a Blob without awaiting, so a share can still start inside the tap. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",");
  if (header === undefined || base64 === undefined) throw new Error("Malformed data URL");
  const mimeType = header.slice("data:".length, header.indexOf(";"));
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
}
