import { createHash, randomUUID } from "node:crypto";
import { Config } from "src/config";
import { initModels } from "src/models/data-models/init-models";
import { organisations } from "src/models/data-models/organisations";
import { schools } from "src/models/data-models/school";
import { schoolusers } from "src/models/data-models/schoolusers";
import { students } from "src/models/data-models/students";
import { curriculums } from "src/models/data-models/curriculums";
import { grades } from "src/models/data-models/grades";
import { levels } from "src/models/data-models/levels";
import { levelquizquestions } from "src/models/data-models/levelquizquestions";
import { questions } from "src/models/data-models/questions";
import { contenttranslations } from "src/models/data-models/contenttranslations";
import { studentprogress } from "src/models/data-models/studentprogress";
import { studentlevelsprogress } from "src/models/data-models/studentlevelsprogress";
import { studentgradesprogress } from "src/models/data-models/studentgradesprogress";
import { studentawards } from "src/models/data-models/studentawards";
import { SchoolRole } from "src/models/enums/school.role.enum";
import { dbinstance } from "src/services/dbservice";
import { QuestionController } from "src/modules/question/question.controller";
import { ResultController } from "./result.controller";

/**
 * The per-organisation quiz-pass rule (organisations.settingsconfig.requireLessonQuizPass) on the module (level) quiz,
 * through the real ResultController.savelevelquizresult, the real business classes and a real MySQL schema; and the
 * module quiz's questions in the learner's content language through the real QuestionController.
 *
 * This spec writes rows, so it runs ONLY when MODULE_QUIZ_DB_SPEC=1 is set AND the configured database name contains
 * "_scratch_" (a throwaway database built by the migrations). Anywhere else (CI, a developer's own database) the whole
 * file is skipped. Every row it creates carries a generated id and is removed again in afterAll.
 *
 * Content: one grade with two modules.
 *   M  points 40, quiz points 40 (a pass completes it and earns the module's award)
 *   N  points 100, quiz points 40 (a pass leaves it at 40%, not complete)
 * Each module quiz has two active questions, so one correct answer is 50% (fail) and two are 100% (pass, the pass line
 * being 80%).
 */
const dbname = Config.fortyk.api.rpi.database.name;
const enabled = process.env.MODULE_QUIZ_DB_SPEC === "1" && /_scratch_/.test(dbname);
const suite = enabled ? describe : describe.skip;

const ids = {
  curriculum: randomUUID(),
  grade: randomUUID(),
  levelM: randomUUID(),
  levelN: randomUUID(),
  q1: randomUUID(),
  q2: randomUUID(),
  qOff: randomUUID(),
};
const OPTION_ID = randomUUID();
const OPTION_TEXT = "Option text";
const QUESTION_TEXT = "Question text";
const TEXT_KM = "សំណួរ";
const OPTION_KM = "ជម្រើស";
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

const orgIds: string[] = [];
const schoolIds: string[] = [];
const learnerIds: string[] = [];
const schoolUserIds: string[] = [];
const quizQuestionIds: Record<string, [string, string]> = {};
let switchedOffAttach = "";

type Learner = { studentid: string; schooluserid: string; schoolid: string; organisationid: string; studentfirstname: string };

const sql = async (query: string, replacements: Record<string, unknown> = {}) =>
  dbinstance.getdbinstance().query(query, { replacements });

const makeOrg = async (settingsconfig: unknown): Promise<string> => {
  const organisationid = randomUUID();
  orgIds.push(organisationid);
  await organisations.create({
    organisationid,
    organisationname: `Org ${organisationid.slice(0, 8)}`,
    organisationcode: organisationid.slice(0, 12),
    organisationstatus: true,
    uitheme: "default",
    settingsconfig: settingsconfig as object | null,
    isdeleted: false,
  } as never);
  return organisationid;
};

const makeLearner = async (organisationid: string): Promise<Learner> => {
  const schoolid = randomUUID();
  const schooluserid = randomUUID();
  const studentid = randomUUID();
  schoolIds.push(schoolid);
  schoolUserIds.push(schooluserid);
  learnerIds.push(studentid);
  await schools.create({ schoolid, schoolname: `School ${schoolid.slice(0, 8)}`, curriculums: [ids.curriculum], organisationid } as never);
  await schoolusers.create({
    schooluserid,
    schoolusername: `u${schooluserid.slice(0, 12)}`,
    schooluserpasswordhash: "x",
    schooluserrole: SchoolRole.STUDENT,
    schoolname: "Fixture school",
    schoolid,
  } as never);
  await students.create({
    studentid,
    studentfirstname: "សុភា",
    genderid: 1,
    city: "c",
    country: "k",
    state: "s",
    curriculumid: ids.curriculum,
    schooluserid,
    schoolid,
  } as never);
  return { studentid, schooluserid, schoolid, organisationid, studentfirstname: "សុភា" };
};

let clock = Date.UTC(2026, 10, 1, 8, 0, 0);
const nextTime = () => new Date((clock += 60_000));

const submitQuiz = (learner: Learner, levelid: string, correct: 0 | 1 | 2, starttime: Date = nextTime()) => {
  const [a, b] = quizQuestionIds[levelid];
  return new ResultController().savelevelquizresult(
    levelid,
    {
      result: [a, b].map((levelquizquestionid, i) => ({
        levelid,
        levelquizquestionid,
        questionid: i === 0 ? ids.q1 : ids.q2,
        iscorrect: i < correct,
        tries: 1,
      })),
      starttime,
      endtime: new Date(starttime.getTime() + 1000),
    } as never,
    learner as never,
  );
};

const attempts = async (learner: Learner, levelid: string) => {
  const rows = await studentprogress.findAll({
    where: { studentid: learner.studentid, studentprogressreferenceid: levelid },
    order: [["starttime", "ASC"]],
    raw: true,
  });
  return rows.map((r) => ({ points: r.points, ispass: Boolean(r.ispass), pct: Number(r.resultpercentage) }));
};

const totals = async (learner: Learner, levelid: string) => {
  const level = await studentlevelsprogress.findOne({ where: { studentid: learner.studentid, levelid }, raw: true });
  const grade = await studentgradesprogress.findOne({ where: { studentid: learner.studentid, gradeid: ids.grade }, raw: true });
  const awards = await studentawards.count({ where: { studentid: learner.studentid, levelid } });
  return {
    level: level ? level.points : null,
    completed: level ? Boolean(level.completed) : null,
    grade: grade ? grade.points : null,
    awards,
  };
};

suite("savelevelquizresult with requireLessonQuizPass (real controller, scratch database)", () => {
  let on: string;
  let base: string;

  beforeAll(async () => {
    (dbinstance.getdbinstance() as unknown as { options: { logging: unknown } }).options.logging = false;
    initModels(dbinstance.getdbinstance());
    base = await makeOrg(null);
    await curriculums.create({ curriculumid: ids.curriculum, curriculumname: "Rule curriculum", organisationid: base, levelrecognition: "award", graderecognition: "none", curriculumrecognition: "none" } as never);
    await grades.create({ gradeid: ids.grade, curriculumid: ids.curriculum, gradename: "G", gradeorder: 1, points: 140, passing_points: 100, gradestatus: true, isdeleted: false } as never);
    const level = (levelid: string, name: string, points: number) =>
      levels.create({ levelid, gradeid: ids.grade, levelname: name, points, quiz_points: 40, passing_points: points, levelstatus: true, isdeleted: false } as never);
    await level(ids.levelM, "M", 40);
    await level(ids.levelN, "N", 100);
    const question = (questionid: string) =>
      questions.create({
        questionid,
        templatetypeid: 1,
        questioncorrectvalue: 1,
        questionidentifier: `qi-${questionid.slice(0, 8)}`,
        questiontext: QUESTION_TEXT,
        questionoptions: [{ questionoptionid: OPTION_ID, questionoptiontext: OPTION_TEXT }],
        questionstatus: true,
        isdeleted: false,
        organisationid: base,
      } as never);
    for (const questionid of [ids.q1, ids.q2, ids.qOff]) {
      await question(questionid);
    }
    for (const levelid of [ids.levelM, ids.levelN]) {
      const pair: [string, string] = [randomUUID(), randomUUID()];
      quizQuestionIds[levelid] = pair;
      await levelquizquestions.create({ levelquizquestionid: pair[0], levelid, questionid: ids.q1, levelquizquestionstatus: true, levelquizquestionorder: 1 } as never);
      await levelquizquestions.create({ levelquizquestionid: pair[1], levelid, questionid: ids.q2, levelquizquestionstatus: true, levelquizquestionorder: 2 } as never);
    }
    switchedOffAttach = randomUUID();
    await levelquizquestions.create({ levelquizquestionid: switchedOffAttach, levelid: ids.levelM, questionid: ids.qOff, levelquizquestionstatus: false, levelquizquestionorder: 3 } as never);
    on = await makeOrg({ requireLessonQuizPass: true });
  });

  afterAll(async () => {
    const q = (table: string, column: string, values: string[]) => (values.length ? sql(`DELETE FROM ${table} WHERE ${column} IN (:v)`, { v: values }) : Promise.resolve());
    const progressIds = (await sql("SELECT studentprogressid FROM studentprogress WHERE studentid IN (:v)", { v: learnerIds.length ? learnerIds : [""] }))[0] as { studentprogressid: string }[];
    await q("studentprogressquestions", "studentprogressid", progressIds.map((r) => r.studentprogressid));
    for (const table of ["studentprogress", "studentactives", "studentpoints", "studentawards", "studentcertificates", "studentlearningsprogress", "studentlessonsprogress", "studentlevelsprogress", "studentgradesprogress", "students"]) {
      await q(table, "studentid", learnerIds);
    }
    await q("schoolusers", "schooluserid", schoolUserIds);
    await q("schools", "schoolid", schoolIds);
    await q("contenttranslations", "organisationid", orgIds);
    await q("levelquizquestions", "levelid", [ids.levelM, ids.levelN]);
    await q("questions", "questionid", [ids.q1, ids.q2, ids.qOff]);
    await q("levels", "levelid", [ids.levelM, ids.levelN]);
    await q("grades", "gradeid", [ids.grade]);
    await q("curriculums", "curriculumid", [ids.curriculum]);
    await q("organisations", "organisationid", orgIds);
    // check that the cleanup worked: nothing of ours is left
    const left = (await sql("SELECT (SELECT COUNT(*) FROM studentprogress WHERE studentid IN (:l)) a, (SELECT COUNT(*) FROM organisations WHERE organisationid IN (:o)) b, (SELECT COUNT(*) FROM levels WHERE levelid IN (:x)) c, (SELECT COUNT(*) FROM contenttranslations WHERE organisationid IN (:o)) d, (SELECT COUNT(*) FROM studentawards WHERE studentid IN (:l)) e", {
      l: learnerIds.length ? learnerIds : [""],
      o: orgIds,
      x: [ids.levelM, ids.levelN],
    }))[0] as { a: number; b: number; c: number; d: number; e: number }[];
    expect(left[0]).toEqual({ a: 0, b: 0, c: 0, d: 0, e: 0 });
    await dbinstance.getdbinstance().close();
  });

  describe("with the setting on", () => {
    it("a failed attempt is saved with its real percentage and 0 points: the module is not completed, no award, grade does not rise", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelM, 1);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 0, ispass: false, pct: 50 }]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 0, completed: false, grade: 0, awards: 0 });
    });

    it("an all-wrong attempt is saved at 0 percent with 0 points", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelM, 0);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 0, ispass: false, pct: 0 }]);
    });

    it("two failed attempts in a row still earn 0", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelM, 1);
      await submitQuiz(learner, ids.levelM, 0);
      expect(await attempts(learner, ids.levelM)).toEqual([
        { points: 0, ispass: false, pct: 50 },
        { points: 0, ispass: false, pct: 0 },
      ]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 0, completed: false, grade: 0, awards: 0 });
    });

    it("a failed attempt then a pass earns the quiz's points once; the module completes and is awarded", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelM, 1);
      await submitQuiz(learner, ids.levelM, 2);
      expect(await attempts(learner, ids.levelM)).toEqual([
        { points: 0, ispass: false, pct: 50 },
        { points: 40, ispass: true, pct: 100 },
      ]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("several failed attempts then a pass still add the quiz's points exactly once", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelN, 0);
      await submitQuiz(learner, ids.levelN, 1);
      await submitQuiz(learner, ids.levelN, 0);
      await submitQuiz(learner, ids.levelN, 2);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 40, completed: false, grade: 40, awards: 0 });
    });

    it("a pass on the first attempt behaves as before", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelM, 2);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 40, ispass: true, pct: 100 }]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a submission after a pass changes nothing: no new row and no extra points", async () => {
      const learner = await makeLearner(on);
      await submitQuiz(learner, ids.levelM, 2);
      await submitQuiz(learner, ids.levelM, 0);
      await submitQuiz(learner, ids.levelM, 2);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 40, ispass: true, pct: 100 }]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("fail, pass, then two resubmissions: the quiz's points are credited once, at every step", async () => {
      const learner = await makeLearner(on);
      const expected = { level: 40, completed: false, grade: 40, awards: 0 };
      await submitQuiz(learner, ids.levelN, 1);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 0, completed: false, grade: 0, awards: 0 });
      await submitQuiz(learner, ids.levelN, 2);
      expect(await totals(learner, ids.levelN)).toEqual(expected);
      await submitQuiz(learner, ids.levelN, 1);
      expect(await totals(learner, ids.levelN)).toEqual(expected);
      await submitQuiz(learner, ids.levelN, 2);
      expect(await totals(learner, ids.levelN)).toEqual(expected);
      expect(await attempts(learner, ids.levelN)).toEqual([
        { points: 0, ispass: false, pct: 50 },
        { points: 40, ispass: true, pct: 100 },
      ]);
    });

    it("a replay of the same failed submission (same start time) adds no row, no points and no award", async () => {
      const learner = await makeLearner(on);
      const starttime = nextTime();
      await submitQuiz(learner, ids.levelM, 1, starttime);
      const before = { attempts: await attempts(learner, ids.levelM), totals: await totals(learner, ids.levelM) };
      await submitQuiz(learner, ids.levelM, 1, starttime);
      expect({ attempts: await attempts(learner, ids.levelM), totals: await totals(learner, ids.levelM) }).toEqual(before);
      expect(before.attempts).toHaveLength(1);
    });

    it("a replay of a failed submission, with a pass after it, still adds the quiz's points once", async () => {
      const learner = await makeLearner(on);
      const starttime = nextTime();
      await submitQuiz(learner, ids.levelM, 1, starttime);
      await submitQuiz(learner, ids.levelM, 1, starttime);
      await submitQuiz(learner, ids.levelM, 2);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a resent pass (same start time) adds no row, no points and no second award, and answers success", async () => {
      const learner = await makeLearner(on);
      const starttime = nextTime();
      await submitQuiz(learner, ids.levelM, 2, starttime);
      const before = { attempts: await attempts(learner, ids.levelM), totals: await totals(learner, ids.levelM) };
      await expect(submitQuiz(learner, ids.levelM, 2, starttime)).resolves.toEqual({ data: true, error: false });
      expect({ attempts: await attempts(learner, ids.levelM), totals: await totals(learner, ids.levelM) }).toEqual(before);
      expect(before.totals).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("with the setting off, a resent failed submission adds no row and credits the quiz's points once", async () => {
      const learner = await makeLearner(await makeOrg(null));
      const starttime = nextTime();
      await submitQuiz(learner, ids.levelM, 1, starttime);
      await expect(submitQuiz(learner, ids.levelM, 1, starttime)).resolves.toEqual({ data: true, error: false });
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 40, ispass: false, pct: 50 }]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a pass dated before a failed attempt is credited once: the next submission adds nothing", async () => {
      const learner = await makeLearner(on);
      const t5 = nextTime();
      const t10 = new Date(t5.getTime() + 5 * 60_000);
      await submitQuiz(learner, ids.levelN, 1, t10);
      await submitQuiz(learner, ids.levelN, 2, t5);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 40, completed: false, grade: 40, awards: 0 });
      await submitQuiz(learner, ids.levelN, 0);
      await submitQuiz(learner, ids.levelN, 2);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 40, completed: false, grade: 40, awards: 0 });
      // The credit settle step brings the newest stored attempt to the held credit too (as for the lesson quiz), so the
      // later-dated failed row reads 40 here; the totals above are the proof that the credit is held once.
      expect(await attempts(learner, ids.levelN)).toEqual([
        { points: 40, ispass: true, pct: 100 },
        { points: 40, ispass: false, pct: 50 },
      ]);
    });

    it("a failed attempt dated before a stored one that held 40 points moves nothing, and a later pass changes nothing more", async () => {
      const before = await makeOrg(null);
      const learner = await makeLearner(before);
      const t5 = nextTime();
      const t10 = new Date(t5.getTime() + 5 * 60_000);
      const t20 = new Date(t5.getTime() + 15 * 60_000);
      await submitQuiz(learner, ids.levelM, 1, t10); // setting off: holds 40 points
      await organisations.update({ settingsconfig: { requireLessonQuizPass: true } } as never, { where: { organisationid: before } });
      await submitQuiz(learner, ids.levelM, 1, t5);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
      await submitQuiz(learner, ids.levelM, 2, t20);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a failed attempt dated before a failed attempt that earned 0 moves nothing", async () => {
      const learner = await makeLearner(on);
      const t5 = nextTime();
      const t10 = new Date(t5.getTime() + 5 * 60_000);
      await submitQuiz(learner, ids.levelM, 1, t10);
      await submitQuiz(learner, ids.levelM, 0, t5);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 0, completed: false, grade: 0, awards: 0 });
      expect(await attempts(learner, ids.levelM)).toHaveLength(2);
      await submitQuiz(learner, ids.levelM, 2);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a failed attempt dated before a pass takes the already-passed path: no row, nothing changes", async () => {
      const learner = await makeLearner(on);
      const t5 = nextTime();
      const t10 = new Date(t5.getTime() + 5 * 60_000);
      await submitQuiz(learner, ids.levelM, 2, t10);
      await submitQuiz(learner, ids.levelM, 1, t5);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 40, ispass: true, pct: 100 }]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a failed attempt left from before the setting was on (holding 40 points): the next failed attempt takes those points back, never below 0 and never twice, and a later pass brings them back once", async () => {
      const before = await makeOrg(null);
      const learner = await makeLearner(before);
      await submitQuiz(learner, ids.levelN, 1); // setting off: a fail earns the full 40 points
      expect(await attempts(learner, ids.levelN)).toEqual([{ points: 40, ispass: false, pct: 50 }]);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 40, completed: false, grade: 40, awards: 0 });

      await organisations.update({ settingsconfig: { requireLessonQuizPass: true } } as never, { where: { organisationid: before } });
      await submitQuiz(learner, ids.levelN, 1); // setting on: the new fail earns 0
      expect(await attempts(learner, ids.levelN)).toEqual([
        { points: 40, ispass: false, pct: 50 },
        { points: 0, ispass: false, pct: 50 },
      ]);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 0, completed: false, grade: 0, awards: 0 });

      await submitQuiz(learner, ids.levelN, 2);
      expect(await totals(learner, ids.levelN)).toEqual({ level: 40, completed: false, grade: 40, awards: 0 });
    });
  });

  describe("with the setting off or not strictly true, a failed attempt earns the full points as before", () => {
    const off: [string, unknown][] = [
      ["absent from a settings object", {}],
      ["no settings at all (null)", null],
      ["the string \"true\"", { requireLessonQuizPass: "true" }],
      ["the number 1", { requireLessonQuizPass: 1 }],
      ["false", { requireLessonQuizPass: false }],
      ["null", { requireLessonQuizPass: null }],
    ];
    it.each(off)("setting %s", async (_name, settingsconfig) => {
      const learner = await makeLearner(await makeOrg(settingsconfig));
      await submitQuiz(learner, ids.levelM, 1);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 40, ispass: false, pct: 50 }]);
      expect(await totals(learner, ids.levelM)).toEqual({ level: 40, completed: true, grade: 40, awards: 1 });
    });

    it("a learner whose token carries no organisation is scored as before", async () => {
      const learner = await makeLearner(await makeOrg({ requireLessonQuizPass: true }));
      await submitQuiz({ ...learner, organisationid: undefined as never }, ids.levelM, 1);
      expect(await attempts(learner, ids.levelM)).toEqual([{ points: 40, ispass: false, pct: 50 }]);
    });
  });

  describe("GET question/level/:levelid in the learner's content language", () => {
    const fetchQuiz = async (organisationid: string, header: string | undefined) => {
      const learner = await makeLearner(organisationid);
      return new QuestionController().getlevelquestion(ids.levelM, learner as never, header);
    };
    const translate = async (organisationid: string, rowid: string, field: string, subkey: string, text: string, basetext: string) =>
      contenttranslations.create({ translationid: randomUUID(), organisationid, tablename: "questions", rowid, field, subkey, language: "km", text, sourcehash: sha(basetext), lastupdated: new Date() } as never);

    // One translation per (row, field, subkey, language) whichever organisation owns it, so each case starts clean.
    afterEach(async () => {
      await sql("DELETE FROM contenttranslations WHERE tablename = 'questions' AND rowid IN (:v)", { v: [ids.q1, ids.q2, ids.qOff] });
    });

    it("a Khmer translation overlays the question and its options; no translation keeps the stored text; the switched-off question is absent", async () => {
      const org = await makeOrg(null);
      await sql("UPDATE organisations SET contentlanguage = 'en' WHERE organisationid = :id", { id: org });
      await translate(org, ids.q1, "questiontext", "", TEXT_KM, QUESTION_TEXT);
      await translate(org, ids.q1, "questionoptiontext", OPTION_ID, OPTION_KM, OPTION_TEXT);
      const body = await fetchQuiz(org, "1");
      const rows = body.data.levelquizquestions;
      expect(rows.map((r: { levelquizquestionid: string }) => r.levelquizquestionid)).not.toContain(switchedOffAttach);
      expect(rows).toHaveLength(2);
      const byid = (qid: string) => rows.find((r: { question: { questionid: string } }) => r.question.questionid === qid).question;
      expect(byid(ids.q1).translations).toEqual({ km: { questiontext: TEXT_KM, [`questionoptiontext.${OPTION_ID}`]: OPTION_KM } });
      expect(byid(ids.q2).translations).toEqual({});
      expect(byid(ids.q2).questiontext).toBe(QUESTION_TEXT);
      expect(body.contentlanguage).toBe("en");
    });

    it("another organisation's translation is never served", async () => {
      const other = await makeOrg(null);
      await translate(other, ids.q1, "questiontext", "", TEXT_KM, QUESTION_TEXT);
      const mine = await makeOrg(null);
      const body = await fetchQuiz(mine, "1");
      expect(JSON.stringify(body)).not.toContain(TEXT_KM);
    });

    it("without the header the response carries no translations and no content language", async () => {
      const org = await makeOrg(null);
      await translate(org, ids.q1, "questiontext", "", TEXT_KM, QUESTION_TEXT);
      const body = await fetchQuiz(org, undefined);
      expect(Object.keys(body).sort()).toEqual(["data", "error"]);
      expect(JSON.stringify(body)).not.toContain(TEXT_KM);
    });
  });
});
