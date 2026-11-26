import { randomUUID } from "node:crypto";
import type { Dirent } from "node:fs";
import { readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";

const ANNOTATIONS_ROUTE = "/api/annotations";
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i;
const NO_CACHE = { "Cache-Control": "no-store" };
const utf8 = new TextDecoder("utf-8", { fatal: true });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAnnotations(bytes: ArrayBuffer | Uint8Array) {
  const document: unknown = JSON.parse(utf8.decode(bytes), (_key, value: unknown) => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error("Annotation numbers must be finite");
    }
    return value;
  });
  if (!isRecord(document) || document.version !== 1 ||
      !Array.isArray(document.annotations) || !document.annotations.every(isRecord)) {
    throw new Error("Expected a version 1 annotations document");
  }
  return document;
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_CACHE });
}

function missingFile(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}

async function readAnnotations(filename: string): Promise<Response> {
  try {
    return json(parseAnnotations(await readFile(filename)));
  } catch (error) {
    return missingFile(error)
      ? json({ version: 1, annotations: [] })
      : json({ error: "Cannot read annotations.json" }, 500);
  }
}

async function writeAtomically(filename: string, payload: string) {
  const temporary = join(dirname(filename), ".annotations-" + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, payload, { flag: "wx", mode: 0o600 });
    await rename(temporary, filename);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function saveAnnotations(request: Request, host: string, filename: string): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "http://" + host) {
    return json({ error: "Expected a same-origin request" }, 403);
  }
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return json({ error: "Expected application/json" }, 415);
  }

  let payload: string;
  try {
    const bytes = await request.arrayBuffer();
    const contentLength = request.headers.get("Content-Length");
    if (contentLength !== null && bytes.byteLength !== Number(contentLength)) {
      throw new Error("Incomplete annotations document");
    }
    payload = JSON.stringify(parseAnnotations(bytes), null, 2) + "\n";
  } catch {
    return json({ error: "Invalid annotations document" }, 400);
  }

  try {
    await writeAtomically(filename, payload);
    return json({ saved: true });
  } catch {
    return json({ error: "Cannot save annotations.json" }, 500);
  }
}

function insideDirectory(directory: string, filename: string): boolean {
  const path = relative(directory, filename);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

function directoryListing(children: Dirent[], method: string) {
  const links = children.sort((a, b) => a.name.localeCompare(b.name)).map(entry => {
    const suffix = entry.isDirectory() ? "/" : "";
    const label = entry.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return '<li><a href="' + encodeURIComponent(entry.name) + suffix + '">' + label + suffix + "</a></li>";
  });
  const html = '<!doctype html><meta charset="utf-8"><title>Prototype files</title><ul>' + links.join("") + "</ul>";
  return new Response(method === "HEAD" ? null : html, {
    headers: { ...NO_CACHE, "Content-Type": "text/html; charset=utf-8", "Content-Length": String(Buffer.byteLength(html)) },
  });
}

async function serveStatic(directory: string, url: URL, method: string): Promise<Response> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return json({ error: "Invalid path" }, 400);
  }

  try {
    let filename = await realpath(join(directory, pathname));
    if (!insideDirectory(directory, filename)) return json({ error: "File not found" }, 404);
    let info = await stat(filename);
    if (info.isDirectory()) {
      if (!url.pathname.endsWith("/")) {
        const location = url.pathname + "/" + url.search;
        return new Response(null, { status: 301, headers: { ...NO_CACHE, Location: location } });
      }
      const children = await readdir(filename, { withFileTypes: true });
      const index = ["index.html", "index.htm"].find(name => children.some(entry =>
        entry.name === name && (entry.isFile() || entry.isSymbolicLink()),
      ));
      if (!index) return directoryListing(children, method);
      filename = await realpath(join(filename, index));
      if (!insideDirectory(directory, filename)) return json({ error: "File not found" }, 404);
      info = await stat(filename);
    }
    if (!info.isFile()) return json({ error: "File not found" }, 404);
    const file = Bun.file(filename);
    return new Response(method === "HEAD" ? null : file, {
      headers: { ...NO_CACHE, "Content-Type": file.type, "Content-Length": String(info.size) },
    });
  } catch {
    return json({ error: "File not found" }, 404);
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { port: { type: "string", default: "0" }, help: { type: "boolean", short: "h" } },
  });
  const usage = "Usage: bun serve.ts <prototype-dir> [--port 0]";
  if (values.help) {
    console.log(usage + "\nPort 0 picks a free local port.");
    return;
  }
  if (positionals.length !== 1) throw new Error(usage);
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || port > 65535) {
    throw new Error("--port must be between 0 and 65535");
  }

  const directory = await realpath(positionals[0]);
  if (!(await stat(directory)).isDirectory()) throw new Error("Not a directory: " + directory);
  const annotations = join(directory, "annotations.json");
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: false,
    maxRequestBodySize: MAX_REQUEST_BYTES,
    fetch(request) {
      const host = request.headers.get("Host");
      if (!host || !LOOPBACK_HOST.test(host)) {
        return json({ error: "Use a loopback hostname" }, 400);
      }

      const url = new URL(request.url);
      if (url.pathname === ANNOTATIONS_ROUTE) {
        if (request.method === "GET") return readAnnotations(annotations);
        if (request.method === "POST") return saveAnnotations(request, host, annotations);
        return new Response(null, { status: 405, headers: { ...NO_CACHE, Allow: "GET, POST" } });
      }
      if (request.method === "GET" || request.method === "HEAD") return serveStatic(directory, url, request.method);
      return json({ error: "Unknown endpoint" }, 404);
    },
  });
  console.log(server.url.href);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
