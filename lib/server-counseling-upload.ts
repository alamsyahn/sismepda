import sharp from "sharp"
import { ApiError } from "./api-errors"
import { detectProfilePhotoType } from "./profile"
import { isMagazinePdf } from "./euks-magazines"
import {
  assertUploadAllowedForSlot,
  getUploadPolicy,
} from "./server-upload-policy"
import type { ChatFile } from "./server-counseling-chat"

export async function readChatPayload(
  request: Request,
): Promise<{ command: unknown; file?: ChatFile }> {
  const policy = await getUploadPolicy("euks.counseling.attachment")
  // Bound the actual stream, including chunked requests, before parsing multipart.
  const max = Math.min(policy.maxBytes, 64 * 1024 * 1024) + 64 * 1024
  if (Number(request.headers.get("content-length") ?? 0) > max)
    throw new ApiError(413, "Lampiran melebihi batas unggah.")
  if (!request.body) throw new ApiError(400, "Permintaan tidak valid.")
  const reader = request.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let bytes = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > max) {
        await reader.cancel()
        throw new ApiError(413, "Lampiran melebihi batas unggah.")
      }
      chunks.push(new Uint8Array(value))
    }
  } finally {
    reader.releaseLock()
  }
  const type = request.headers.get("content-type") ?? ""
  const response = new Response(new Blob(chunks), {
    headers: { "Content-Type": type },
  })
  if (type.startsWith("application/json")) {
    if (bytes > 8192) throw new ApiError(413, "Permintaan terlalu besar.")
    return { command: await response.json().catch(() => null) }
  }
  if (!type.startsWith("multipart/form-data;"))
    throw new ApiError(415, "Gunakan formulir lampiran.")
  const form = await response.formData().catch(() => null)
  if (
    !form ||
    [...form.keys()].some(
      (key) =>
        !["command", "file"].includes(key) || form.getAll(key).length !== 1,
    )
  )
    throw new ApiError(400, "Lampiran tidak valid.")
  const raw = form.get("command")
  const file = form.get("file")
  if (
    typeof raw !== "string" ||
    raw.length > 8192 ||
    !(file instanceof File) ||
    !file.size
  )
    throw new ApiError(400, "Pilih satu berkas.")
  let command: unknown
  try {
    command = JSON.parse(raw)
  } catch {
    throw new ApiError(400, "Permintaan tidak valid.")
  }
  const buffer = Buffer.from(await file.arrayBuffer())
  let mimeType: string | null = detectProfilePhotoType(buffer)
  let kind = "image"
  let content: Buffer = buffer
  let name = "gambar.webp"
  if (mimeType) {
    await assertUploadAllowedForSlot("euks.counseling.attachment", {
      size: buffer.length,
      detectedMimeType: mimeType,
    })
    try {
      content = await sharp(buffer, {
        limitInputPixels: 24_000_000,
        animated: false,
      })
        .rotate()
        .webp({ quality: 85 })
        .toBuffer()
    } catch {
      throw new ApiError(415, "Gambar tidak dapat dibaca.")
    }
    mimeType = "image/webp"
  } else if (isMagazinePdf(buffer)) {
    mimeType = "application/pdf"
    kind = "document"
    name = "dokumen.pdf"
  } else if (
    buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
    buffer.subarray(0, 512).includes(Buffer.from("webm"))
  ) {
    mimeType = "audio/webm"
    kind = "audio"
    name = "rekaman.webm"
  } else if (
    buffer.subarray(0, 4).toString() === "OggS" &&
    (buffer.subarray(0, 512).includes(Buffer.from("OpusHead")) ||
      buffer.subarray(0, 512).includes(Buffer.from("vorbis")))
  ) {
    mimeType = "audio/ogg"
    kind = "audio"
    name = "rekaman.ogg"
  } else if (
    buffer.length > 24 &&
    buffer.subarray(4, 8).toString() === "ftyp" &&
    /^(M4A |isom|mp42)/.test(buffer.subarray(8, 12).toString())
  ) {
    mimeType = "audio/mp4"
    kind = "audio"
    name = "rekaman.m4a"
  } else if (file.type === "text/plain" && !buffer.includes(0)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buffer)
      mimeType = "text/plain"
      kind = "document"
      name = "dokumen.txt"
    } catch {
      /* rejected below */
    }
  }
  if (!mimeType)
    throw new ApiError(
      415,
      "Gunakan JPG, PNG, WebP, voice note WebM/Ogg/M4A, PDF atau TXT UTF-8.",
    )
  await assertUploadAllowedForSlot("euks.counseling.attachment", {
    size: content.length,
    detectedMimeType: mimeType,
  })
  return {
    command,
    file: {
      kind,
      mimeType,
      name,
      size: content.length,
      content: new Uint8Array(content),
    },
  }
}
