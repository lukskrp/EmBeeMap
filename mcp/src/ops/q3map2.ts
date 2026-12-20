// Locked q3map2 handling for headless import (specs/agentic-import-spec.md §3).
//
// The binary is NEVER committed: it resolves at runtime from
// --q3map2 > EMBEE_Q3MAP2 > <cwd>/src-tauri/target/debug/q3map2.exe > PATH,
// and is SHA-256 hash-gated (createHash) before the first spawn. Mismatch
// or missing binary => CodedError("IO", ...) (exit 2), no spawn. Convert
// argv matches src-tauri/src/main.rs convert_bsp exactly.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { CodedError } from "../envelope";

export const Q3MAP2_EXPECTED_SHA256 = "C38475D0E691DCF6E2CA2C69145E6C3DFFF953192BB99145E0B578271D77C88B";
export const LOCKED_Q3MAP2_SHA256 = Q3MAP2_EXPECTED_SHA256;
const EXPECTED_PREFIX = Q3MAP2_EXPECTED_SHA256.slice(0, 8);
const SPAWN_TIMEOUT_MS = 600000;
const LOG_TAIL_LINES = 40;

export type Q3Map2Source = "flag" | "env" | "default" | "path";

export interface Q3Map2Resolution {
  bin: string;
  source: Q3Map2Source;
}

export interface StageResult {
  /** Full argv including the binary, as spawned. */
  argv: string[];
  /** Argument list only (no binary). */
  args: string[];
  cwd: string;
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  /** Trailing lines of combined stdout+stderr. */
  logTail: string;
  warnings: string[];
}

export interface ConvertResult {
  bin: string;
  bspPath: string;
  /** Converted .map path (<stem>_converted.map next to the .bsp). */
  mapPath: string;
  path: string;
  argv: string[];
  args: string[];
  exitCode: number | null;
  logTail: string;
  warnings: string[];
  sha256: string;
}

function ioError(message: string): CodedError {
  return new CodedError("IO", message);
}

/** SHA-256 (uppercase hex) of a file's bytes. */
export function hashFileSha256(path: string): string {
  const data = readFileSync(path);
  return createHash("sha256").update(data).digest("hex").toUpperCase();
}

/**
 * Hash-gate a candidate binary: the file must exist and hash to the locked
 * pin. Returns the verified uppercase SHA-256. Throws CodedError("IO")
 * with the expected hash prefix on any failure (fail closed, no spawn).
 */
export function verifyQ3Map2Hash(bin: string): string {
  let st;
  try {
    st = statSync(bin);
  } catch {
    throw ioError(`q3map2 binary not found: ${bin} (expected SHA256 ${EXPECTED_PREFIX}…, got missing)`);
  }
  if (!st.isFile()) {
    throw ioError(`q3map2 path is not a file: ${bin} (expected SHA256 ${EXPECTED_PREFIX}…)`);
  }
  let hash: string;
  try {
    hash = hashFileSha256(bin);
  } catch {
    throw ioError(`cannot read q3map2 binary: ${bin} (expected SHA256 ${EXPECTED_PREFIX}…)`);
  }
  if (hash !== Q3MAP2_EXPECTED_SHA256) {
    throw ioError(`q3map2 hash mismatch for ${bin}: got ${hash.slice(0, 8)}…, expected ${EXPECTED_PREFIX}… (locked binary ${Q3MAP2_EXPECTED_SHA256})`);
  }
  return hash;
}

/** Alias kept short for call sites that gate before staging spawns. */
export const verifyQ3Map2 = verifyQ3Map2Hash;

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Search PATH (process.env.PATH entries, PATHEXT extensions on Windows) for an executable name. */
function findOnPath(name: string): string | null {
  const pathEnv = process.env["PATH"] ?? "";
  const dirs = pathEnv.split(process.platform === "win32" ? ";" : ":").filter(Boolean);
  const names: string[] = [name];
  if (process.platform === "win32" && !/\.(exe|cmd|bat|com)$/i.test(name)) {
    const pathext = (process.env["PATHEXT"] ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean);
    for (const ext of pathext) names.push(`${name}${ext.toLowerCase()}`);
    if (!names.includes(`${name}.exe`)) names.push(`${name}.exe`);
  }
  for (const dir of dirs) {
    for (const n of names) {
      const candidate = join(dir, n);
      if (isFile(candidate)) return resolve(candidate);
    }
  }
  return null;
}

function resolveExplicit(candidate: string, source: "flag" | "env"): Q3Map2Resolution {
  const abs = isAbsolute(candidate) ? candidate : resolve(process.cwd(), candidate);
  if (isFile(abs)) {
    verifyQ3Map2Hash(abs);
    return { bin: abs, source };
  }
  // A bare name (no separators) may still resolve through PATH.
  if (!candidate.includes("/") && !candidate.includes("\\")) {
    const onPath = findOnPath(candidate);
    if (onPath) {
      verifyQ3Map2Hash(onPath);
      return { bin: onPath, source };
    }
  }
  throw ioError(`q3map2 binary not found via ${source === "flag" ? "--q3map2" : "EMBEE_Q3MAP2"}: ${candidate} (expected SHA256 ${EXPECTED_PREFIX}…, got missing)`);
}

/**
 * Resolve + hash-verify the locked q3map2 binary.
 * Precedence: explicit flag > EMBEE_Q3MAP2 env >
 * <cwd>/src-tauri/target/debug/q3map2.exe > PATH.
 * Explicit/env candidates fail closed (no fallthrough); the default
 * path falls through to PATH when absent. Throws CodedError("IO").
 */
export function resolveQ3Map2(explicit?: string): string {
  return resolveQ3Map2Detailed(explicit).bin;
}

export function resolveQ3Map2Detailed(explicit?: string): Q3Map2Resolution {
  if (explicit !== undefined) {
    if (typeof explicit !== "string" || !explicit) throw ioError("--q3map2 needs a binary path");
    return resolveExplicit(explicit, "flag");
  }
  const env = process.env["EMBEE_Q3MAP2"];
  if (env !== undefined && env !== "") return resolveExplicit(env, "env");
  const fallback = join(process.cwd(), "src-tauri", "target", "debug", "q3map2.exe");
  if (isFile(fallback)) {
    verifyQ3Map2Hash(fallback);
    return { bin: resolve(fallback), source: "default" };
  }
  const onPath = findOnPath(process.platform === "win32" ? "q3map2.exe" : "q3map2");
  if (onPath) {
    verifyQ3Map2Hash(onPath);
    return { bin: onPath, source: "path" };
  }
  throw ioError(
    `q3map2 binary not found (looked for --q3map2, $EMBEE_Q3MAP2, ${fallback}, and PATH; ` +
    `expected SHA256 ${EXPECTED_PREFIX}… of locked binary ${Q3MAP2_EXPECTED_SHA256})`
  );
}

/** Lines that look like compiler warnings/errors (deduped, order preserved, capped). */
export function warnLines(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^wrote .*\.bsp/i.test(line) && !/warn|error/i.test(line)) continue;
    if (!/\b(warning|error|failed|failure|leak|overflow)\b|can't|could not|not found|missing|bad\s|unexpected/i.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
    if (out.length >= 200) break;
  }
  return out;
}

function logTailOf(text: string): string {
  const lines = text.split(/\r?\n/);
  return lines.slice(-LOG_TAIL_LINES).join("\n").trim();
}

export interface RunStageOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * Spawn one q3map2 stage synchronously (TZ=UTC, 600s timeout, hidden
 * window). Nonzero exits are reported in the result (callers turn them
 * into structured compile failures); spawn errors and timeouts throw
 * CodedError("IO"). The binary is hash-gated before the spawn.
 */
export function runStage(bin: string, args: string[], opts: RunStageOptions = {}): StageResult {
  verifyQ3Map2Hash(bin);
  const cwd = opts.cwd ?? process.cwd();
  const timeout = opts.timeoutMs ?? SPAWN_TIMEOUT_MS;
  const result = spawnSync(bin, args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, TZ: "UTC", ...(opts.env ?? {}) },
  });
  if (result.error) {
    const err = result.error as NodeJS.ErrnoException;
    if (err.code === "ETIMEDOUT") {
      throw ioError(`q3map2 timed out after ${timeout}ms: ${[bin, ...args].join(" ")}`);
    }
    throw ioError(`failed to spawn q3map2 ${bin}: ${err.message} (expected SHA256 ${EXPECTED_PREFIX}…)`);
  }
  const stdout = typeof result.stdout === "string" ? result.stdout : "";
  const stderr = typeof result.stderr === "string" ? result.stderr : "";
  const combined = [stdout, stderr].filter(Boolean).join("\n");
  return {
    argv: [bin, ...args],
    args: [...args],
    cwd,
    exitCode: typeof result.status === "number" ? result.status : null,
    signal: result.signal ? String(result.signal) : null,
    stdout,
    stderr,
    logTail: logTailOf(combined),
    warnings: warnLines(combined),
  };
}

/** Derived convert output path: <stem>_converted.map next to the .bsp (mirrors main.rs). */
export function convertedMapPath(bspPath: string): string {
  const stem = basename(bspPath).replace(/\.bsp$/i, "");
  return join(dirname(bspPath), `${stem}_converted.map`);
}

/**
 * Decompile a .bsp with the locked binary: hash-gate, spawn
 * `-convert -format map -game ja <bsp>` (exact argv from main.rs
 * convert_bsp), then verify <stem>_converted.map exists.
 * Throws CodedError("IO") on gate/spawn/nonzero/missing-output failures.
 */
export function convert(bin: string, bspPath: string): ConvertResult {
  if (typeof bspPath !== "string" || !bspPath) throw ioError("convert needs a .bsp path");
  const sha256 = verifyQ3Map2Hash(bin);
  const args = ["-convert", "-format", "map", "-game", "ja", bspPath];
  const stage = runStage(bin, args);
  if (stage.exitCode !== 0) {
    throw ioError(
      `q3map2 convert exited ${stage.exitCode ?? stage.signal ?? "unknown"} for ${bspPath}` +
      (stage.logTail ? `: ${stage.logTail.split("\n").slice(-3).join(" | ")}` : "")
    );
  }
  const mapPath = convertedMapPath(bspPath);
  if (!existsSync(mapPath) || !isFile(mapPath)) {
    throw ioError(`q3map2 convert finished but output is missing: ${mapPath}`);
  }
  return {
    bin,
    bspPath,
    mapPath,
    path: mapPath,
    argv: stage.argv,
    args: stage.args,
    exitCode: stage.exitCode,
    logTail: stage.logTail,
    warnings: stage.warnings,
    sha256,
  };
}
