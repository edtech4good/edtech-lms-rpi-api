import { ResultBusiness } from "./result.business";
import { LessonBusiness } from "./lesson.business";
import { studentprogress, studentprogressquestions } from "src/models/data-models/init-models";
import { dbinstance } from "src/services/dbservice";

/**
 * createlevelquizprogress decides when a module quiz attempt moves the module's points, and by how much (the twin of
 * result.business.lessonquizreward.spec.ts). The models are an in-memory table (no database, no .env) and LessonBusiness
 * is replaced by a recorder, so what is pinned is the call to updateLevelQuizReward: its old points, the points the
 * attempt earned, and whether it is made at all.
 */
jest.mock("./lesson.business");

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("createlevelquizprogress: when an attempt moves the module's points", () => {
  let rows: Row[];
  let reward: jest.Mock;
  let scores: jest.Mock;
  const user = { studentid: "s1", studentfirstname: "សុភា" } as never;
  const level = { levelid: "lv1", quiz_points: 40 } as never;
  const t = (minutes: number) => new Date(Date.UTC(2026, 10, 1, 8, minutes));

  beforeEach(() => {
    rows = [];
    reward = jest.fn().mockResolvedValue(undefined);
    scores = jest.fn().mockResolvedValue(undefined);
    const proto = (LessonBusiness as unknown as { prototype: Record<string, unknown> }).prototype;
    proto.updateLevelQuizReward = reward;
    proto.setstudentactive = jest.fn().mockResolvedValue(undefined);
    proto.addstudentlevelquizscores = scores;
    proto.updateuserdailypointsBylevelquiz = jest.fn().mockResolvedValue(undefined);
    jest.spyOn(dbinstance, "getdbinstance").mockReturnValue({ transaction: async () => ({ commit: async () => undefined, rollback: async () => undefined }) } as never);
    jest.spyOn(studentprogressquestions, "create").mockResolvedValue({} as never);
    jest.spyOn(studentprogress, "findOne").mockImplementation((async (options: { where: Row; order?: [string, string][] }) => {
      const where = options.where;
      let found = rows.filter((r) => Object.keys(where).every((k) => k === "verified" || (where[k] instanceof Date ? r[k]?.getTime() === where[k].getTime() : r[k] === where[k])));
      const order = options.order?.[0];
      if (order) {
        found = [...found].sort((a, b) => (a.starttime.getTime() - b.starttime.getTime()) * (order[1] === "DESC" ? -1 : 1));
      }
      return found[0] ?? null;
    }) as never);
    jest.spyOn(studentprogress, "findOrCreate").mockImplementation((async (options: { where: Row; defaults: Row }) => {
      const existing = rows.find((r) => r.studentid === options.where.studentid && r.studentprogressreferenceid === options.where.studentprogressreferenceid && r.starttime.getTime() === options.where.starttime.getTime());
      if (existing) return [existing, false];
      const row = { ...options.defaults };
      rows.push(row);
      return [row, true];
    }) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  const save = (minute: number, points: number, ispass: boolean, passrule: boolean) =>
    new ResultBusiness().createlevelquizprogress(
      { studentid: "s1", starttime: t(minute), endtime: t(minute), ispass, passpercentage: ispass ? 100 : 50, actualanswers: "[]", studentprogressreferenceid: "lv1", marks: 1, points, fullpoints: 40, verified: false },
      level,
      user,
      passrule,
    );
  // [old points, points the attempt earned (undefined: the quiz's own points)]
  const rewardArgs = () => reward.mock.calls.map((c) => [c[2], c[5]]);

  it("rule on, the first attempt a fail earning 0: the module is credited 0, not the quiz's points", async () => {
    await save(1, 0, false, true);
    expect(rewardArgs()).toEqual([[null, 0]]);
    expect(rows).toHaveLength(1);
  });

  it("rule on: a second fail earning 0 again moves nothing but is saved", async () => {
    await save(1, 0, false, true);
    await save(2, 0, false, true);
    expect(rewardArgs()).toEqual([[null, 0]]);
    expect(rows).toHaveLength(2);
  });

  it("rule on: a pass after a fail that earned 0 gives the quiz's points over an old 0", async () => {
    await save(1, 0, false, true);
    await save(2, 40, true, true);
    expect(rewardArgs()).toEqual([
      [null, 0],
      [0, 40],
    ]);
  });

  it("rule on: a pass on the first attempt gives the quiz's points", async () => {
    await save(1, 40, true, true);
    expect(rewardArgs()).toEqual([[null, 40]]);
  });

  it("rule on: a fail after an earlier attempt that held 40 points takes the 40 back", async () => {
    await save(1, 40, false, false);
    await save(2, 0, false, true);
    expect(rewardArgs()).toEqual([
      [null, undefined],
      [40, 0],
    ]);
  });

  it("rule on: a failed attempt dated before the newest stored attempt moves no points, and is saved", async () => {
    await save(10, 40, false, false);
    await save(5, 0, false, true);
    expect(rewardArgs()).toEqual([[null, undefined]]);
    expect(rows).toHaveLength(2);
  });

  it("rule on: a pass dated before a stored failed attempt is still credited", async () => {
    await save(10, 0, false, true);
    await save(5, 40, true, true);
    expect(rewardArgs()).toEqual([
      [null, 0],
      [0, 40],
    ]);
  });

  it("rule off: the module is credited the quiz's own points whatever the outcome (no earned value is passed)", async () => {
    await save(1, 40, false, false);
    expect(rewardArgs()).toEqual([[null, undefined]]);
  });

  it("rule off: a failed attempt dated before the newest stored one moves points exactly as before", async () => {
    await save(10, 40, false, false);
    await save(5, 30, false, false);
    expect(rewardArgs()).toEqual([
      [null, undefined],
      [40, undefined],
    ]);
  });

  describe("a resent result (same start time)", () => {
    it("moves nothing, scores nothing and adds no row", async () => {
      await save(1, 0, false, true);
      await save(1, 0, false, true);
      expect(rewardArgs()).toEqual([[null, 0]]);
      expect(scores).toHaveBeenCalledTimes(1);
      expect(rows).toHaveLength(1);
    });

    it("answers the stored row, not an error", async () => {
      const first = await save(1, 40, true, true);
      const again = await save(1, 40, true, true);
      expect(again).toBe(first);
    });

    it("a replay that loses the race on the unique key reads the winner's row instead of failing", async () => {
      const { UniqueConstraintError } = jest.requireActual("sequelize");
      await save(1, 40, true, true);
      (studentprogress.findOrCreate as unknown as jest.Mock).mockRejectedValueOnce(new UniqueConstraintError({}));
      const again = await save(1, 40, true, true);
      expect(again).toBe(rows[0]);
      expect(scores).toHaveBeenCalledTimes(1);
    });
  });
});
