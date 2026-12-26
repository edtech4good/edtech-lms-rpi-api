import { Op } from "sequelize";
import { contenttranslations } from "src/models/data-models/contenttranslations";
import { curriculums } from "src/models/data-models/curriculums";
import { grades } from "src/models/data-models/grades";
import { initModels } from "src/models/data-models/init-models";
import { lessonlearnings } from "src/models/data-models/lessonlearnings";
import { lessonpracticequestions } from "src/models/data-models/lessonpracticequestions";
import { lessonpractices } from "src/models/data-models/lessonpractices";
import { lessonquizquestions } from "src/models/data-models/lessonquizquestions";
import { lessonquizzes } from "src/models/data-models/lessonquizzes";
import { lessons } from "src/models/data-models/lessons";
import { levelquizquestions } from "src/models/data-models/levelquizquestions";
import { levels } from "src/models/data-models/levels";
import { organisations } from "src/models/data-models/organisations";
import { questions } from "src/models/data-models/questions";
import { rpiuseraccess } from "src/models/data-models/rpiuseraccess";
import { schools } from "src/models/data-models/school";
import { schoolusers } from "src/models/data-models/schoolusers";
import { standards } from "src/models/data-models/standards";
import { studentactives } from "src/models/data-models/studentactives";
import { studentawards } from "src/models/data-models/studentawards";
import { studentcertificates } from "src/models/data-models/studentcertificates";
import { studentlearningprogress } from "src/models/data-models/studentlearningprogress";
import { studentlessonsprogress } from "src/models/data-models/studentlessonsprogress";
import { studentlevelsprogress } from "src/models/data-models/studentlevelsprogress";
import { studentpoints } from "src/models/data-models/studentpoints";
import { studentprogress } from "src/models/data-models/studentprogress";
import { studentprogressquestions } from "src/models/data-models/studentprogressquestions";
import { students } from "src/models/data-models/students";
import { dbinstance } from "src/services/dbservice";
import { learner, teacherPagesCases } from "src/test-support/teacher-pages-cases";
import { fixtureRows, QUIZ, STUDENT } from "src/test-support/teacher-pages-fixture";
import { latestTry, stuckOn, TryRow } from "./class-numbers";

/**
 * The teacher pages' numbers, computed by the real business code over an in-memory stand-in of the models holding the
 * rows of teacher-pages-fixture.ts. teacher-pages.db.spec.ts runs the same cases on MySQL.
 *
 * The stand-in knows equality (text compared without case, as the database's collation does), lists, `Op.in`,
 * `notIn`, `gt`, `gte`, `lt`, `and` and `or`, ordering, one grouped MAX and the one include the quiz content reads; any
 * other condition throws. It returns every column of a row, whatever attributes a read names.
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Model = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const MODELS: Record<string, Model> = {
  organisations,
  schools,
  standards,
  curriculums,
  grades,
  levels,
  lessons,
  lessonquizzes,
  lessonlearnings,
  lessonpractices,
  lessonpracticequestions,
  questions,
  lessonquizquestions,
  levelquizquestions,
  schoolusers,
  students,
  rpiuseraccess,
  studentactives,
  studentprogress,
  studentprogressquestions,
  studentlearningprogress,
  studentlessonsprogress,
  studentlevelsprogress,
  studentpoints,
  studentawards,
  studentcertificates,
  contenttranslations,
};

let tables: Record<string, Row[]> = {};
let asked = 0;

const comparable = (value: unknown): unknown =>
  value instanceof Date ? value.getTime() : typeof value === "string" ? value.toLowerCase() : typeof value === "boolean" ? Number(value) : value ?? null;
const equal = (a: unknown, b: unknown) => comparable(a) === comparable(b);

const meets = (value: unknown, condition: unknown): boolean => {
  if (condition === null || condition === undefined) return value === null || value === undefined;
  if (Array.isArray(condition)) return condition.some((c) => equal(value, c));
  if (typeof condition === "object" && !(condition instanceof Date)) {
    const operators = Object.getOwnPropertySymbols(condition);
    if (operators.length === 0) throw new Error(`the stand-in does not know the condition ${JSON.stringify(condition)}`);
    return operators.every((op) => {
      const wanted = (condition as Record<symbol, unknown>)[op];
      if (op === Op.in) return meets(value, wanted);
      if (op === Op.notIn) return !meets(value, wanted);
      if (op === Op.gt) return value !== null && value !== undefined && (comparable(value) as number) > (comparable(wanted) as number);
      if (op === Op.gte) return value !== null && value !== undefined && (comparable(value) as number) >= (comparable(wanted) as number);
      if (op === Op.lt) return value !== null && value !== undefined && (comparable(value) as number) < (comparable(wanted) as number);
      throw new Error(`the stand-in does not know the operator ${String(op)}`);
    });
  }
  return equal(value, condition);
};

const matches = (row: Row, where: Row | undefined): boolean => {
  if (!where) return true;
  const named = Object.entries(where).every(([key, condition]) => meets(row[key], condition));
  const combined = Object.getOwnPropertySymbols(where).every((op) => {
    const parts = (where as Record<symbol, Row[]>)[op];
    if (op === Op.and) return parts.every((part) => matches(row, part));
    if (op === Op.or) return parts.some((part) => matches(row, part));
    throw new Error(`the stand-in does not know the operator ${String(op)}`);
  });
  return named && combined;
};

const ordered = (rows: Row[], order: unknown): Row[] => {
  const keys = ((order ?? []) as Array<string | [string, string]>).map((o) => (Array.isArray(o) ? { column: o[0], down: o[1] === "DESC" } : { column: o, down: false }));
  return [...rows].sort((a, b) => {
    for (const { column, down } of keys) {
      const x = comparable(a[column]) as string;
      const y = comparable(b[column]) as string;
      if (x !== y) return (x < y ? -1 : 1) * (down ? -1 : 1);
    }
    return 0;
  });
};

const grouped = (rows: Row[], options: Row): Row[] => {
  const [group] = options.group as string[];
  const maxima = (options.attributes as unknown[]).filter((a): a is [{ fn: string; args: Array<{ col: string }> }, string] => Array.isArray(a));
  const byKey = new Map<unknown, Row[]>();
  for (const row of rows) byKey.set(comparable(row[group]), [...(byKey.get(comparable(row[group])) ?? []), row]);
  return [...byKey.values()].map((of) => {
    const out: Row = { [group]: of[0][group] };
    for (const [{ fn, args }, name] of maxima) {
      if (fn !== "MAX") throw new Error(`the stand-in does not know ${fn}`);
      const values = of.map((r) => r[args[0].col]).filter((v) => v !== null && v !== undefined) as Date[];
      out[name] = values.length ? new Date(Math.max(...values.map((v) => v.getTime()))) : null;
    }
    return out;
  });
};

/** The quiz content's include: the attaching row's question must exist and meet the condition. */
const included = (rows: Row[], options: Row): Row[] => {
  const include = (options.include ?? []) as Array<{ association: string; where: Row; required: boolean }>;
  return include.reduce((left, one) => {
    if (one.association !== "question" || !one.required) throw new Error("the stand-in does not know this include");
    return left.filter((row) => tables.questions.some((q) => equal(q.questionid, row.questionid) && matches(q, one.where)));
  }, rows);
};

const read = (name: string, options: Row = {}): Row[] => {
  asked += 1;
  let rows = included(tables[name].filter((row) => matches(row, options.where)), options);
  if (options.group) rows = grouped(rows, options);
  return ordered(rows, options.order).map((row) => ({ ...row }));
};

beforeAll(() => initModels(dbinstance.getdbinstance()));

beforeEach(() => {
  tables = Object.fromEntries(Object.keys(MODELS).map((name) => [name, []]));
  Object.assign(tables, fixtureRows());
  for (const [name, model] of Object.entries(MODELS)) {
    jest.spyOn(model, "scope").mockReturnValue(model);
    jest.spyOn(model, "findAll").mockImplementation((async (options: Row) => read(name, options)) as never);
    jest.spyOn(model, "findOne").mockImplementation((async (options: Row) => read(name, options)[0] ?? null) as never);
  }
});

afterEach(() => jest.restoreAllMocks());

teacherPagesCases(() => ({
  queries: async (run) => {
    const before = asked;
    await run();
    return asked - before;
  },
  insert: async (rows) => {
    for (const [name, more] of Object.entries(rows)) tables[name].push(...more);
  },
}));

describe("a quiz with no name", () => {
  // here only: the column of the migrated test database takes no null, so these rows cannot be written there
  it("stays null in a learner's quizzes", async () => {
    tables.lessonquizzes.find((q) => q.lessonquizid === QUIZ.q4)!.lessonquizname = null;
    expect((await learner(STUDENT.busy)).quizzes[0].lessonquiz).toStrictEqual({ lessonquizid: QUIZ.q4, lessonquizname: null });
  });
});

describe("which quiz and which try", () => {
  const result = (name: string, tries: number, best: number, passed = false) => ({ name, result: { tries, best, passed, lasttry: new Date(0) } });

  it("names the quiz with the most tries, then the lowest best, then the first in teaching order", () => {
    expect(stuckOn([result("a", 3, 10), result("b", 4, 70), result("c", 4, 60), result("d", 4, 60)])?.name).toBe("c");
    expect(stuckOn([result("a", 2, 0), result("b", 9, 80, true)])).toBeUndefined();
  });

  it("takes the latest start as the latest try, then the higher id, whatever the order the rows come in", () => {
    const row = (studentprogressid: string, second: number) => ({ studentprogressid, starttime: new Date(second * 1000) }) as TryRow;
    for (const tries of [[row("b", 2), row("a", 2), row("z", 1)], [row("z", 1), row("a", 2), row("b", 2)]]) {
      expect(latestTry(tries).studentprogressid).toBe("b");
    }
  });
});
