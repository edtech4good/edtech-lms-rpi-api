import { ExecutionContext, INestApplication, UnauthorizedException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { sign } from "jsonwebtoken";
import { Sequelize } from "sequelize";
import request from "supertest";
import { Config } from "src/config";
import { initModels, setuprelationshipforreport } from "src/models/data-models/init-models";
import { SchoolRole } from "src/models/enums/school.role.enum";
import { LessonLearningController } from "src/modules/lesson/lesson.learning.controller";
import { QuestionController } from "src/modules/question/question.controller";
import { ResultController } from "src/modules/result/result.controller";
import { JwtAccessStrategy } from "src/services/auth.strategy";
import { install, rawQueries, tables, writes, written } from "src/test-support/memory-database";
import { LearnerOnlyGuard } from "./learner-only.guard";

/**
 * A result, or a video position, is taken from a learner only: the five routes that store something a learner
 * did, driven through their real controllers, guards and business classes over an in-memory database that
 * records every write. The token's role alone decides.
 *
 * Every caller's token carries the same learner record, so that only the role (and `is_teacher_acc`) differs.
 */
jest.mock("src/business/token.business", () => ({
  TokenBusiness: jest.fn().mockImplementation(() => ({ tokenExists: jest.fn().mockResolvedValue(true) })),
}));
jest.mock("src/business/token-claims", () => ({
  checkTokenClaims: jest.fn().mockResolvedValue(undefined),
  organisationIsActive: jest.fn().mockResolvedValue(true),
  assertCanSignIn: jest.fn().mockResolvedValue(undefined),
}));

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const uid = (n: number): string => `a1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ORG, SCHOOL, STUDENT, SCHOOLUSER, CURRICULUM, GRADE] = [1, 2, 3, 4, 5, 6].map(uid);
const [LEVEL, LESSON, LEARNING, PRACTICE, QUIZ, DOCUMENT, QUESTION, BASELINE] = [11, 12, 13, 14, 15, 16, 17, 18].map(uid);
const [PRACTICE_JOIN, QUIZ_JOIN, LEVEL_JOIN, BASELINE_JOIN] = [21, 22, 23, 24].map(uid);
const NOWHERE = uid(99);
const NOW = "2026-10-29T08:00:00.000Z";

const live = { isdeleted: false };
const rows = (): Array<[string, Row]> => [
  ["organisations", { organisationid: ORG, organisationstatus: true, contentlanguage: "en", ...live }],
  ["schools", { schoolid: SCHOOL, organisationid: ORG, schoolname: "School", curriculums: [CURRICULUM], ...live }],
  ["students", { studentid: STUDENT, schooluserid: SCHOOLUSER, schoolid: SCHOOL, schoolname: "School", curriculumid: CURRICULUM, curriculumids: [CURRICULUM], studentfirstname: "Sophea", isactive: 1, is_teacher_acc: false }],
  ["curriculums", { curriculumid: CURRICULUM, curriculumname: "Programme", curriculumstatus: true, organisationid: ORG, ...live }],
  ["grades", { gradeid: GRADE, curriculumid: CURRICULUM, gradename: "Grade", gradeorder: 1, gradestatus: true, points: 100, ...live }],
  ["levels", { levelid: LEVEL, gradeid: GRADE, levelname: "Level", levelorder: 1, levelstatus: true, points: 100, quiz_points: 20, passing_points: 80, ...live }],
  ["lessons", { lessonid: LESSON, levelid: LEVEL, lessonname: "Lesson", lessonorder: 1, lessonstatus: true, total_points: 100, passing_points: 80, learning_points: 20, quizzes_points: 40, practices_points: 40, practicecount: 1, quizcount: 1, ...live }],
  ["lessonlearnings", { lessonlearningid: LEARNING, lessonid: LESSON, lessonlearningname: "Learning", lessonlearningorder: 1, lessonlearningstatus: true, documentid: DOCUMENT, points: 20 }],
  ["lessonpractices", { lessonpracticeid: PRACTICE, lessonid: LESSON, lessonpracticename: "Practice", lessonpracticeorder: 1, lessonpracticestatus: true, points: 40 }],
  ["lessonquizzes", { lessonquizid: QUIZ, lessonid: LESSON, lessonquizname: "Quiz", lessonquizorder: 1, lessonquizstatus: true, points: 40 }],
  ["curriculumbaseline", { curriculumbaselineid: BASELINE, curriculumid: CURRICULUM, baselinename: "Baseline", baselinestatus: true, schoolid: [SCHOOL], ...live }],
  ["documents", { documentid: DOCUMENT, documenttypeid: 2, documentname: "video.mp4", organisationid: ORG, ...live }],
  ["questions", {
    questionid: QUESTION, templatetypeid: 1, questiontext: "Question", questionheading: { headingfile: null, headingtext: "Heading" },
    questionoptions: [
      { questionoptionid: "opt-1", questionoptiontext: "yes", questionoptionsequence: 1, questionoptioniscorrect: true, questionassociate: null, questionoptionfile: null },
      { questionoptionid: "opt-2", questionoptiontext: "no", questionoptionsequence: 2, questionoptioniscorrect: false, questionassociate: null, questionoptionfile: null },
    ],
    questiondistractors: [], questionfeedback: null, questionstatus: true, organisationid: ORG, ...live,
  }],
  ["lessonpracticequestions", { lessonpracticequestionid: PRACTICE_JOIN, lessonpracticeid: PRACTICE, questionid: QUESTION, lessonpracticequestionstatus: true, lessonpracticequestionorder: 1 }],
  ["lessonquizquestions", { lessonquizquestionid: QUIZ_JOIN, lessonquizid: QUIZ, questionid: QUESTION, lessonquizquestionstatus: true, lessonquizquestionorder: 1 }],
  ["levelquizquestions", { levelquizquestionid: LEVEL_JOIN, levelid: LEVEL, questionid: QUESTION, levelquizquestionstatus: true, levelquizquestionorder: 1 }],
  ["baselinequestion", { baselinequestionid: BASELINE_JOIN, curriculumbaselineid: BASELINE, questionid: QUESTION, baselinequestionstatus: true, baselinequestionorder: 1 }],
];

interface Route {
  name: string;
  url: (id: string) => string;
  id: string;
  body: object;
  /** Writes this route's submission must make for a learner (among others). */
  stores: string[];
}
const times = { starttime: NOW, endtime: NOW };
/** An item of a result: the one question, answered correctly. */
const item = (container: object) => ({ result: [{ iscorrect: true, questionid: QUESTION, ...container }], ...times });
const RESULT_STORES = ["studentprogress.findOrCreate", "studentprogressquestions.create", "studentactives.create"];
const ROUTES: Route[] = [
  { name: "POST /result/lesson/practice/:lessonpracticeid", url: (id) => `/result/lesson/practice/${id}`, id: PRACTICE, stores: RESULT_STORES,
    body: item({ lessonpracticeid: PRACTICE, lessonpracticequestionid: PRACTICE_JOIN, tries: 1 }) },
  { name: "POST /result/lesson/quiz/:lessonquizid", url: (id) => `/result/lesson/quiz/${id}`, id: QUIZ, stores: RESULT_STORES,
    body: item({ lessonquizid: QUIZ, lessonquizquestionid: QUIZ_JOIN }) },
  { name: "POST /result/level/quiz/:levelid", url: (id) => `/result/level/quiz/${id}`, id: LEVEL, stores: RESULT_STORES,
    body: item({ levelid: LEVEL, levelquizquestionid: LEVEL_JOIN }) },
  // a baseline result is one plain create, not a findOrCreate
  { name: "POST /result/baseline/question/:curriculumbaselineid", url: (id) => `/result/baseline/question/${id}`, id: BASELINE,
    stores: ["studentprogress.create", "studentprogressquestions.create", "studentactives.create"],
    body: item({ curriculumbaselineid: BASELINE, baselinequestionid: BASELINE_JOIN }) },
  { name: "POST /lesson/learning/:lessonlearningid/progress", url: (id) => `/lesson/learning/${id}/progress`, id: LEARNING,
    stores: ["studentlearningprogress.create", "studentactives.create"],
    body: { ended: true, time: 10, content_length: 20, date: NOW } },
];

let sequelize: Sequelize;
let app: INestApplication;

const seed = (isTeacherAccount = false) => {
  tables.clear();
  const byTable: Record<string, string> = {};
  for (const model of Object.values(sequelize.models)) byTable[model.tableName] = model.name;
  for (const [table, row] of rows()) {
    const name = byTable[table];
    if (!name) throw new Error(`no model for the table ${table}`);
    tables.set(name, [...(tables.get(name) ?? []), table === "students" ? { ...row, is_teacher_acc: isTeacherAccount } : row]);
  }
};

interface Caller {
  /** As a token may carry it: the number, the same as text, or nothing usable. */
  role?: SchoolRole | number | string | null;
  is_teacher_acc?: boolean;
}
const LEARNER: Caller = { role: SchoolRole.STUDENT, is_teacher_acc: false };
const STAFF: Array<[string, Caller]> = [
  ["a teacher", { role: SchoolRole.TEACHER }],
  ["a school administrator", { role: SchoolRole.ADMIN }],
  ["a super administrator", { role: SchoolRole.SUPERADMIN }],
  ["a teacher whose role is the text \"3\"", { role: "3" }],
];
const bearer = ({ role, is_teacher_acc }: Caller): string =>
  `Bearer ${sign(
    { jti: "jti", sub: SCHOOLUSER, schooluserid: SCHOOLUSER, studentid: STUDENT, schooluserrole: role, is_teacher_acc, schoolid: SCHOOL, organisationid: ORG, curriculumids: [CURRICULUM], schoolname: "School", studentfirstname: "Sophea" },
    Config.fortyk.api.rpi.applicationsecret,
    { expiresIn: "5m" },
  )}`;
const post = (caller: Caller, url: string, body: object) => request(app.getHttpServer()).post(url).set("Authorization", bearer(caller)).send(body);
const get = (caller: Caller, url: string) => request(app.getHttpServer()).get(url).set("Authorization", bearer(caller));

/** Every write of one submission with what it was handed; generated ids and clock readings are blanked. */
const submit = async (route: Route, caller: Caller) => {
  seed(caller.is_teacher_acc);
  writes.length = 0;
  written.length = 0;
  const res = await post(caller, route.url(route.id), route.body);
  const known = new Set([ORG, SCHOOL, STUDENT, SCHOOLUSER, CURRICULUM, GRADE, LEVEL, LESSON, LEARNING, PRACTICE, QUIZ, DOCUMENT, QUESTION, BASELINE, PRACTICE_JOIN, QUIZ_JOIN, LEVEL_JOIN, BASELINE_JOIN]);
  const stored = JSON.stringify(writes.map((what, i) => [what, written[i]]))
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => (known.has(id) ? id : "<new>"))
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<time>");
  return { status: res.status, body: res.body, writes: [...writes], stored };
};

beforeAll(async () => {
  sequelize = new Sequelize("test", "test", "test", { dialect: "mysql", logging: false });
  initModels(sequelize);
  setuprelationshipforreport(sequelize);
  const moduleRef = await Test.createTestingModule({
    controllers: [LessonLearningController, QuestionController, ResultController],
    providers: [JwtAccessStrategy],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});
afterAll(async () => {
  await app.close();
});
beforeEach(() => {
  delete process.env.GRADING_MODE;
  delete process.env.REQUIRE_GRADED_ANSWERS;
  install(sequelize);
  seed();
});
afterEach(() => jest.restoreAllMocks());

describe.each(ROUTES)("$name takes what a learner did, from a learner only", (route) => {
  it("a learner's submission is stored and answered", async () => {
    const learner = await submit(route, LEARNER);
    expect([learner.status, learner.body]).toEqual([200, { data: true, error: false }]);
    expect(learner.writes).toEqual(expect.arrayContaining(route.stores));
    expect(learner.stored).toContain(STUDENT);
  });

  it.each(STAFF)("%s gets 403 and nothing is written", async (_who, caller) => {
    // the same submission from a learner does write, so the empty list below is a refusal
    expect((await submit(route, LEARNER)).writes).toEqual(expect.arrayContaining(route.stores));
    const staff = await submit(route, caller);
    expect(staff.status).toBe(403);
    expect(staff.writes).toEqual([]);
    expect(rawQueries).toEqual([]);
  });

  it.each([
    ["a learner's account for a teacher (is_teacher_acc)", { role: SchoolRole.STUDENT, is_teacher_acc: true }],
    ["a token without a role", { is_teacher_acc: false }],
    ["a token with the role as the text \"4\"", { role: "4", is_teacher_acc: false }],
    ["a token with the role null", { role: null, is_teacher_acc: false }],
    ["a token with the role 0", { role: 0, is_teacher_acc: false }],
  ] as Array<[string, Caller]>)("%s is a learner: the same answer and the same rows", async (_who, caller) => {
    const learner = await submit(route, LEARNER);
    const other = await submit(route, caller);
    expect(learner.writes).toEqual(expect.arrayContaining(route.stores));
    expect([other.status, other.body]).toEqual([learner.status, learner.body]);
    expect(other.writes).toEqual(learner.writes);
    expect(other.stored).toBe(learner.stored);
  });

  it("a teacher gets 403, not 400, for a body that does not pass validation", async () => {
    const bad = { result: "not a list", ended: "not a flag" };
    // the body is one a learner is refused for
    expect((await post(LEARNER, route.url(route.id), bad)).status).toBe(400);
    writes.length = 0;
    expect((await post({ role: SchoolRole.TEACHER }, route.url(route.id), bad)).status).toBe(403);
    expect(writes).toEqual([]);
  });

  it("a teacher gets 403, not 404, for content that does not exist", async () => {
    expect((await post(LEARNER, route.url(NOWHERE), route.body)).status).toBe(404);
    writes.length = 0;
    expect((await post({ role: SchoolRole.TEACHER }, route.url(NOWHERE), route.body)).status).toBe(403);
    expect(writes).toEqual([]);
  });

  it("nobody signed in gets 401", async () => {
    const res = await request(app.getHttpServer()).post(route.url(route.id)).send(route.body);
    expect(res.status).toBe(401);
    expect(writes).toEqual([]);
  });
});

describe("LearnerOnlyGuard without a user on the request", () => {
  it("fails closed with a 401", () => {
    const context = { switchToHttp: () => ({ getRequest: () => ({}) }) } as unknown as ExecutionContext;
    expect(() => new LearnerOnlyGuard().canActivate(context)).toThrow(UnauthorizedException);
  });
});

describe("a teacher still reads", () => {
  it.each([
    ["GET /lesson/:lessonid/learning", `/lesson/${LESSON}/learning`, LEARNING],
    ["GET /question/quiz/:lessonquizid", `/question/quiz/${QUIZ}`, QUESTION],
    ["GET /question/practice/:lessonpracticeid", `/question/practice/${PRACTICE}`, QUESTION],
  ])("%s answers", async (_route, url, shows) => {
    const res = await get({ role: SchoolRole.TEACHER }, url);
    expect(res.status).toBe(200);
    expect(res.body.error).toBe(false);
    expect(JSON.stringify(res.body.data)).toContain(shows);
  });
});
