import { ResultBusiness } from "./result.business";
import { studentprogress } from "src/models/data-models/init-models";

/**
 * updateLevelQuizPoints settles the credit a passed module quiz holds. The row it writes and the value it answers carry
 * the quiz's own total (what the create path stores), not the whole module's points. The real method runs against
 * in-memory rows (no database, no .env).
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("updateLevelQuizPoints keeps a passed module quiz's own total", () => {
  const user = { studentid: "s1", studentfirstname: "សុភា" } as never;
  const tx = {} as never;
  const t = (minute: number) => new Date(Date.UTC(2026, 10, 1, 8, minute));
  let rows: Row[];

  const make = (minute: number, ispass: boolean): Row => ({
    studentid: "s1",
    studentprogressreferenceid: "lv1",
    studentprogressid: `p${minute}`,
    starttime: t(minute),
    ispass,
    points: 20,
    fullpoints: 20,
    save: jest.fn().mockResolvedValue(undefined),
  });

  beforeEach(() => {
    rows = [make(1, true), make(2, false)];
    jest.spyOn(studentprogress, "findAll").mockImplementation((async () => rows.filter((r) => r.ispass)) as never);
    jest.spyOn(studentprogress, "findOne").mockImplementation((async () => [...rows].sort((a, b) => b.starttime.getTime() - a.starttime.getTime())[0]) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it("a resubmission after a pass leaves fullpoints at the quiz's points, in the rows and in the answer", async () => {
    const level = { levelid: "lv1", quiz_points: 20, points: 100 } as never;
    const credit = await new ResultBusiness().updateLevelQuizPoints(level, user, tx);
    expect(credit).toEqual({ points: 20, fullpoints: 20 });
    expect(rows.map((r) => [r.points, r.fullpoints])).toEqual([[20, 20], [20, 20]]);
  });

  it("a change to the quiz's points moves points and fullpoints together", async () => {
    const level = { levelid: "lv1", quiz_points: 30, points: 100 } as never;
    const credit = await new ResultBusiness().updateLevelQuizPoints(level, user, tx);
    expect(credit).toEqual({ points: 30, fullpoints: 30 });
    expect(rows.map((r) => [r.points, r.fullpoints])).toEqual([[30, 30], [30, 30]]);
  });

  it("answers null when there is no counting pass", async () => {
    rows = [make(2, false)];
    expect(await new ResultBusiness().updateLevelQuizPoints({ levelid: "lv1", quiz_points: 20, points: 100 } as never, user, tx)).toBeNull();
  });
});
