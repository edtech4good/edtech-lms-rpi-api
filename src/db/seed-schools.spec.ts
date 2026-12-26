/* eslint-disable @typescript-eslint/no-var-requires */
import * as fs from "fs";
import * as path from "path";

const { ensureSchoolCurriculum } = require("../../scripts/lib/seed-schools");

const scriptSource = (file: string): string => fs.readFileSync(path.join(__dirname, "..", "..", "scripts", file), "utf8");
const squash = (sql: string): string => sql.replace(/\s+/g, " ").trim();

const SCHOOL = "b0000000-0000-4000-8000-000000000002";
const CURRICULUM = "b0000000-0000-4000-8000-000000000005";

const UPDATE_SQL =
  "UPDATE schools SET curriculums = JSON_ARRAY_APPEND(COALESCE(curriculums, JSON_ARRAY()), '$', ?) " +
  "WHERE schoolid = ? AND NOT JSON_CONTAINS(COALESCE(curriculums, JSON_ARRAY()), JSON_ARRAY(?))";
const CHECK_SQL =
  "SELECT JSON_CONTAINS(COALESCE(curriculums, JSON_ARRAY()), JSON_ARRAY(?)) AS present FROM schools WHERE schoolid = ?";

/** A stand-in connection: records every statement; the check's SELECT answers `present`, or no row when null. */
const fakeConn = (present: number | null) => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    conn: {
      execute: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        if (/^\s*SELECT/.test(sql)) return [present === null ? [] : [{ present }]];
        return [{ affectedRows: 1 }];
      },
    },
  };
};

describe("scripts/lib/seed-schools.js ensureSchoolCurriculum", () => {
  it("runs exactly one UPDATE then one check, with the whole SQL and the parameters as written", async () => {
    const { conn, calls } = fakeConn(1);
    await ensureSchoolCurriculum(conn, SCHOOL, CURRICULUM);
    expect(calls).toHaveLength(2);
    expect(squash(calls[0].sql)).toBe(UPDATE_SQL);
    expect(calls[0].params).toEqual([CURRICULUM, SCHOOL, CURRICULUM]);
    expect(squash(calls[1].sql)).toBe(CHECK_SQL);
    expect(calls[1].params).toEqual([CURRICULUM, SCHOOL]);
  });

  it("throws, naming the school id, when the check finds no row (the school is missing)", async () => {
    const { conn } = fakeConn(null);
    await expect(ensureSchoolCurriculum(conn, SCHOOL, CURRICULUM)).rejects.toThrow(SCHOOL);
  });

  it("throws, naming the school id, when the curriculum is not in the list after the update", async () => {
    const { conn } = fakeConn(0);
    await expect(ensureSchoolCurriculum(conn, SCHOOL, CURRICULUM)).rejects.toThrow(SCHOOL);
  });
});

describe("the content seed puts its curriculum into the demo school's list", () => {
  it("scripts/seed-demo-content.js has the call as its own statement, after its only insert into schools, with the demo school and its curriculum", () => {
    const src = scriptSource("seed-demo-content.js");
    const insert = src.indexOf("INSERT IGNORE INTO schools");
    const call = src.search(/^\s*await ensureSchoolCurriculum\(conn, ID\.school, ID\.curriculum\);/m);
    expect(insert).toBeGreaterThan(-1);
    expect(src.lastIndexOf("INSERT IGNORE INTO schools")).toBe(insert);
    expect(call).toBeGreaterThan(insert);
  });
});
