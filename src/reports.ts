// POST /v1/feedback and POST /v1/crash (schema/v1.json): reports the user
// wrote or chose to send. Multipart: "report" (the JSON) and, for
// feedback, an optional "screenshot"; for a crash, the "dump". They're
// kept privately (D1 and R2) until someone publishes one from the
// dashboard; nothing about the request itself is kept.

import type { Env } from "./env.ts";
import { fail, json, randomId } from "./http.ts";
import { checkWork } from "./pow.ts";
import { validate } from "./validate.ts";

const MAX_BODY = 16 * 1024 * 1024;

interface FileRule {
  part: string;
  required: boolean;
  types: Record<string, { max: number; ok: (b: Uint8Array) => boolean }>;
}

const starts = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

const isJSONObject = (b: Uint8Array) => {
  try {
    const v = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b));
    return v !== null && typeof v === "object" && !Array.isArray(v);
  } catch {
    return false;
  }
};

export const FILE_RULES: Record<"feedback" | "crash", FileRule> = {
  feedback: {
    part: "screenshot",
    required: false,
    types: {
      "image/png": { max: 4 << 20, ok: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
      "image/jpeg": { max: 4 << 20, ok: (b) => starts(b, [0xff, 0xd8, 0xff]) },
    },
  },
  crash: {
    part: "dump",
    required: true,
    types: {
      "application/x-minidump": { max: 15 << 20, ok: (b) => starts(b, [0x4d, 0x44, 0x4d, 0x50]) }, // "MDMP"
      "application/json": { max: 1 << 20, ok: isJSONObject },
    },
  },
};

// fileError returns null when |f| is an acceptable attachment for |type|.
export function fileError(type: "feedback" | "crash", f: { type: string; bytes: Uint8Array } | null): string | null {
  const rule = FILE_RULES[type];
  if (!f) return rule.required ? `${rule.part}: missing` : null;
  const t = rule.types[f.type.split(";")[0].trim().toLowerCase()];
  if (!t) return `${rule.part}: type not allowed`;
  if (f.bytes.length === 0 || f.bytes.length > t.max) return `${rule.part}: size`;
  if (!t.ok(f.bytes)) return `${rule.part}: not what its type says`;
  return null;
}

export async function handleReport(req: Request, env: Env, type: "feedback" | "crash"): Promise<Response> {
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return fail(413, "too_large");
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return fail(400, "bad_request");
  const work = await checkWork(req, env);
  if (work) return fail(403, work);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "bad_request");
  }
  for (const k of form.keys()) {
    if (k !== "report" && k !== FILE_RULES[type].part) return fail(400, "bad_request", `${k}: not allowed`);
  }
  const reportPart = form.get("report");
  let report: Record<string, any>;
  try {
    const text = typeof reportPart === "string" ? reportPart : reportPart ? await reportPart.text() : "";
    if (text.length > 16384) return fail(400, "bad_request");
    report = JSON.parse(text);
  } catch {
    return fail(400, "bad_request");
  }
  const err = validate(report, type);
  if (err) return fail(400, "bad_request", err);

  const filePart = form.get(FILE_RULES[type].part);
  let file: { type: string; bytes: Uint8Array } | null = null;
  if (filePart !== null) {
    if (typeof filePart === "string") return fail(400, "bad_request");
    file = { type: filePart.type, bytes: new Uint8Array(await filePart.arrayBuffer()) };
  }
  const ferr = fileError(type, file);
  if (ferr) return fail(400, "bad_request", ferr);

  const id = randomId();
  let fileKey: string | null = null;
  if (file) {
    fileKey = `${type}/${id}`;
    await env.FILES.put(fileKey, file.bytes, { httpMetadata: { contentType: file.type } });
  }
  const c = report.client;
  await env.DB.prepare(
    `INSERT INTO reports (id, type, kind, created_at, platform, os, version, channel, language,
       text, contact, system, file_key, file_type, file_size)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      type,
      type === "feedback" ? report.kind : report.process,
      Math.floor(Date.now() / 1000),
      c.platform,
      c.os,
      c.version,
      c.channel,
      c.language,
      (type === "feedback" ? report.text : report.note) ?? "",
      report.contact ?? null,
      report.system ? JSON.stringify(report.system) : null,
      fileKey,
      file ? file.type : null,
      file ? file.bytes.length : null,
    )
    .run();
  return json(200, { ok: true });
}
