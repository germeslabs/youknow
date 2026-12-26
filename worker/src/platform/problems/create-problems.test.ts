import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { createProblems } from "./create-problems";

const MINUTE = 60_000;
let db: SqliteDatabase;
let lines: string[];
let time: number;

beforeEach(() => {
  db = openDatabase();
  lines = [];
  time = 1_000_000;
});
afterEach(() => {
  if (db.isOpen) db.close();
});

const start = () =>
  createProblems({
    db,
    logger: createLogger({ stream: { write: (line: string) => void lines.push(line) } }),
    now: () => time,
  });
const openCodes = () =>
  db
    .prepare("SELECT code FROM worker_problems WHERE resolved_at IS NULL ORDER BY code")
    .all()
    .map((row) => row.code);

it("stores and logs only the change, however often a problem is reported", () => {
  const problems = start();
  for (const isOpen of [false, true, true]) problems.set("rpc_behind", "0xaa", isOpen);
  expect(openCodes()).toEqual(["rpc_behind"]);
  expect(lines).toHaveLength(1);

  for (const isOpen of [false, false]) problems.set("rpc_behind", "0xaa", isOpen);
  expect(openCodes()).toEqual([]);
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain("problem is gone");
});

it("opens the same problem again with a new time", () => {
  const problems = start();
  problems.report("gas_empty", "0xaa");
  problems.clear("gas_empty", "0xaa");
  time += MINUTE;
  problems.report("gas_empty", "0xaa");
  expect(db.prepare("SELECT since, resolved_at FROM worker_problems").all()).toEqual([
    { since: time, resolved_at: null },
  ]);
});

it("closes a problem of an earlier process when nobody reports it again", () => {
  start().report("action_failing", "settle:1");
  start().report("gas_empty", "0xaa");
  lines = [];

  const problems = start();
  problems.closeForgotten(true);
  for (let minute = 0; minute < 15; minute++) {
    expect(openCodes()).toEqual(["action_failing", "gas_empty"]);
    time += MINUTE;
    problems.report("gas_empty", "0xaa");
    problems.closeForgotten(true);
  }

  expect(openCodes()).toEqual(["gas_empty"]);
  expect(lines).toHaveLength(1);
});

it("closes nothing while the loops are failing", () => {
  const problems = start();
  problems.report("settlement_late", "round 1");
  for (let minute = 0; minute < 60; minute++) {
    time += MINUTE;
    problems.closeForgotten(false);
  }
  problems.closeForgotten(true);
  expect(openCodes()).toEqual(["settlement_late"]);
});

it("still logs a problem that cannot be stored, and does not throw", () => {
  const problems = start();
  db.close();
  problems.report("gas_empty", "0xaa");
  expect(lines[0]).toContain("could not store a problem");
  expect(lines[1]).toContain('"problem"');
});

it("does not hold up the worker while another process keeps the database locked", () => {
  const folder = mkdtempSync(join(tmpdir(), "youknow-problems-"));
  const path = join(folder, "app.sqlite");
  db.close();
  db = openDatabase(path);
  const other = openDatabase(path);
  try {
    const problems = start();
    other.exec("BEGIN IMMEDIATE");
    const from = performance.now();
    problems.set("rpc_behind", "0xaa", true);
    // The usual wait is 5 seconds.
    expect(performance.now() - from).toBeLessThan(2_000);
    other.exec("ROLLBACK");
    expect(openCodes()).toEqual([]);
    problems.set("rpc_behind", "0xaa", true);
    expect(openCodes()).toEqual(["rpc_behind"]);
  } finally {
    other.close();
    db.close();
    rmSync(folder, { recursive: true });
  }
});
