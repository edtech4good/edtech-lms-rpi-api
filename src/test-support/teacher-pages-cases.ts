import { ActivityProgressBusiness } from "src/business/activityprogress.business";
import { ContentTranslations } from "src/business/content-translations";
import { StudentBusiness } from "src/business/student.business";
import { TeacherPagesBusiness } from "src/business/teacher-pages.business";
import { ApiError } from "src/models/ApiError";
import { ErrorCode } from "src/models/enums/errorcode.enum";
import { SchoolRole } from "src/models/enums/school.role.enum";
import type { Token } from "src/models/token.model";
import {
  activityRow,
  answerRow,
  at,
  ATTACH,
  awardRow,
  certificateRow,
  CLASS,
  CURRICULUM,
  GRADE,
  learnerRows,
  LearnerKey,
  LESSON,
  lessonRow,
  LEVEL,
  LOGIN,
  nextId,
  NOW,
  ORG,
  pointsRow,
  PRIVATE_VALUES,
  QUESTION,
  QUESTION_TEXT,
  QUIZ,
  SCHOOL,
  signInRow,
  SINCE,
  STUDENT,
  TEACHER,
  tryRow,
  uid,
} from "./teacher-pages-fixture";

/**
 * What the teacher pages answer from the rows of teacher-pages-fixture.ts, whatever holds the rows: every expected
 * number is worked out from those rows. Used by teacher-pages.spec.ts (in-memory stand-in of the models) and
 * teacher-pages.db.spec.ts (a throwaway database).
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface TeacherPagesContext {
  /** How many queries `run` asks of the database (or of the stand-in). */
  queries: (run: () => Promise<unknown>) => Promise<number>;
  /** Adds rows, table by table in the order given. */
  insert: (rows: Record<string, Row[]>) => Promise<void>;
}

const pages = new TeacherPagesBusiness();
const translated = () => ContentTranslations.from("1", TEACHER) as ContentTranslations;

export const classes = () => pages.getclasses(TEACHER, NOW);
export const overview = (standardid: string = CLASS.k2, translations?: ContentTranslations) => pages.getclassoverview(TEACHER, standardid, translations, NOW);
export const learner = (studentid: string, translations?: ContentTranslations) => pages.getlearner(TEACHER, studentid, translations, NOW);
export const classModule = (standardid: string, levelid: string, translations?: ContentTranslations) => pages.getclassmodule(TEACHER, standardid, levelid, translations, NOW);
export const classLesson = (standardid: string, lessonid: string, translations?: ContentTranslations) => pages.getclasslesson(TEACHER, standardid, lessonid, translations, NOW);
export const moduleQuiz = (standardid: string, levelid: string, translations?: ContentTranslations) => pages.getclassmodulequiz(TEACHER, standardid, levelid, translations, NOW);

/** The answer of absent content: the same for every id that may not be read. */
export const NOT_FOUND = new ApiError(ErrorCode.NOT_FOUND);
const outcome = async (run: () => Promise<unknown>): Promise<unknown> =>
  run().then(
    (value) => ({ value }),
    (error: ApiError) => ({ error: error.code, message: error.message, status: error.getStatus?.() }),
  );
const absent = { error: NOT_FOUND.code, message: NOT_FOUND.message, status: 404 };

const iso = (date: Date) => date.toISOString();
const K2 = { standardid: CLASS.k2, standardname: "ថ្នាក់ទី ២" };

const module1 = { levelid: LEVEL.m1, levelname: "Module one", levelorder: 1 };
const module2 = { levelid: LEVEL.m2, levelname: "Module two", levelorder: 2 };
const emptyModule = { levelid: LEVEL.empty, levelname: "Module three", levelorder: 3 };
const numbersModule = { levelid: LEVEL.numbers, levelname: "Numbers one", levelorder: 1 };
const beginner = { gradeid: GRADE.beginner, gradename: "Beginner" };
const english = { curriculumid: CURRICULUM.english, curriculumname: "English" };
const firstSteps = { gradeid: GRADE.numbers, gradename: "First steps" };
const numbers = { curriculumid: CURRICULUM.numbers, curriculumname: "Numbers" };
const greetings = { lessonid: LESSON.l1, lessonname: "Greetings", lessonorder: 1 };
const family = { lessonid: LESSON.l2, lessonname: "Family words", lessonorder: 2 };
const atHome = { lessonid: LESSON.l3, lessonname: "Numbers at home", lessonorder: 3 };
const atSchool = { lessonid: LESSON.l4, lessonname: "At school", lessonorder: 1 };
const counting = { lessonid: LESSON.counting, lessonname: "Counting", lessonorder: 1 };
const greetingsQuiz = { lessonquizid: QUIZ.q1, lessonquizname: "Greetings quiz" };
const familyQuiz = { lessonquizid: QUIZ.q2, lessonquizname: "Family quiz" };
const schoolQuiz = { lessonquizid: QUIZ.q4, lessonquizname: "School quiz" };
const countingQuiz = { lessonquizid: QUIZ.counting, lessonquizname: "Counting quiz" };
const countingAgain = { lessonquizid: QUIZ.countingagain, lessonquizname: "Counting again" };

const PEOPLE: Partial<Record<LearnerKey, [string, string]>> = {
  blank: ["", "zed09"],
  nothing: ["ចន្ទា", "chanta09"],
  busy: ["ចន្ទា", "chanta01"],
  stuck: ["ដារ៉ា", "dara02"],
  away: ["បូផា", "bopha03"],
  practice: ["ពិសិដ្ឋ", "pisit06"],
  finished: ["មករា", "makara07"],
  repeat: ["រតនា", "ratana04"],
  signedin: ["វណ្ណា", "vanna05"],
  mixed: ["Sophal", "sophal10"],
  other: ["Vibol", "vibol11"],
  goneclass: ["Kosal", "kosal12"],
  noclass: ["Nary", "nary13"],
  morning: ["Davy", "davy22"],
  onthemark: ["Kiri", "kiri23"],
  resting: ["Nita", "nita24"],
  twice: ["Oudom", "oudom25"],
  undated: ["Rasmey", "rasmey26"],
};
const person = (key: LearnerKey) => ({ studentid: STUDENT[key], firstname: PEOPLE[key]![0], username: PEOPLE[key]![1] });
/** The learners of the class "ថ្នាក់ទី ២", in the order they are listed. */
const CLASS_K2: LearnerKey[] = ["blank", "busy", "nothing", "stuck", "away", "practice", "finished", "repeat", "signedin", "mixed"];
/** Those of them who take "English" (everyone but the learner with no curriculum). */
const ENGLISH: LearnerKey[] = CLASS_K2.filter((key) => key !== "blank");
/** The learners of "Class 10", each at an edge of a rule, in the order they are listed; all take "English". */
const CLASS_C10: LearnerKey[] = ["morning", "onthemark", "resting", "twice", "undated"];
const C10 = { standardid: CLASS.c10, standardname: "Class 10" };

const result = (key: LearnerKey, tries: number, best: number, passed: boolean, lasttry: Date) => ({ studentid: STUDENT[key], tries, best, passed, lasttry: iso(lasttry) });

// quiz 1: busy 50, 80, 90; stuck 10, 20, 30; repeat 20, 61
const quiz1 = {
  tried: 3,
  passed: 1,
  average: 60.33, // (90 + 30 + 61) / 3, two decimals
  hard: true, // 3 tried, 2 not passed: 2 * 3 >= 3
  results: [result("busy", 3, 90, true, at(15)), result("stuck", 3, 30, false, at(13, 9)), result("repeat", 2, 61, false, at(16))],
};
// quiz 2: busy 100, 100; stuck 0; repeat 10, 80, 30
const quiz2 = {
  tried: 3,
  passed: 2,
  average: 60, // (100 + 0 + 80) / 3
  hard: true, // 3 tried, 1 not passed: 1 * 3 >= 3
  results: [result("busy", 2, 100, true, at(16, 8)), result("stuck", 1, 0, false, at(12, 13)), result("repeat", 3, 80, true, at(17))],
};
// quiz 4: busy 80; stuck 40, 50, 60, 70; practice 95; repeat 100
const quiz4 = {
  tried: 4,
  passed: 3,
  average: 86.25, // (80 + 70 + 95 + 100) / 4
  hard: false, // 4 tried, 1 not passed: 1 * 3 < 4
  results: [result("busy", 1, 80, true, at(18)), result("stuck", 4, 70, false, at(11, 13)), result("practice", 1, 95, true, at(1)), result("repeat", 1, 100, true, at(2))],
};
// module 1's quiz: away 0, 50, 79.99; repeat 50.01
const module1Quiz = {
  tried: 2,
  passed: 0,
  average: 65, // (79.99 + 50.01) / 2
  hard: false, // only 2 tried
  results: [result("away", 3, 79.99, false, SINCE), result("repeat", 1, 50.01, false, at(15))],
};

const question = (key: keyof typeof QUESTION) => ({
  questionid: QUESTION[key],
  templatetypeid: 1,
  questiontext: QUESTION_TEXT[key][0],
  questionheading: { headingtext: QUESTION_TEXT[key][1] },
});
const standing = (number: number, tried: number, right: number, key: keyof typeof QUESTION) => ({ number, tried, right, question: question(key) });

// numbers: a1 1, hidden 2 (not listed), a3 3, the switched-off one none, a4 4, a5 5, a6 6, a7 7, a8 8
const quiz1Questions = [
  standing(7, 2, 0, "a7"), // none of 2 right
  standing(6, 1, 0, "a6"), // none of 1 right: the same share, fewer tried
  standing(1, 3, 1, "a1"), // 1 of 3
  standing(3, 2, 1, "a3"), // 1 of 2 (one of busy's two rows is right)
  standing(4, 3, 2, "a4"), // 2 of 3
  standing(5, 0, 0, "a5"), // only answered in tries that are not a learner's latest
  standing(8, 0, 0, "a8"), // only answered by learners who do not count
];
// away's and repeat's latest tries: m1 right for away only, m2 right for nobody
const module1Questions = [standing(2, 2, 0, "m2"), standing(1, 2, 1, "m1")];

const stuckReason = { reason: "stuck", level: module2, lesson: atSchool, tries: 4, best: 70 };
const awayReasons = [
  { reason: "stuck", level: module1, lesson: null, tries: 3, best: 79.99 },
  { reason: "inactive", days: 7 },
];

const listed = (key: LearnerKey, lastactive: Date | null, lessonsCompleted: number, lessonsTotal: number, reasons: Row[] = []) => ({
  ...person(key),
  lastactive: lastactive ? iso(lastactive) : null,
  lessonsCompleted,
  lessonsTotal,
  reasons,
});

/** The overview of the class "ថ្នាក់ទី ២". */
const expectedOverview = () => ({
  asof: iso(NOW),
  recent: {
    days: 7,
    since: iso(SINCE),
    lessonsCompleted: 3, // busy lesson 1, repeat lesson 2, mixed "Counting"
    quizzesPassed: 4, // busy quiz 1 (once) and quiz 4, repeat quiz 2, mixed counting quiz
    awards: 2,
    certificates: 2,
  },
  class: K2,
  totals: {
    learners: 10,
    active: 6, // busy, stuck, practice, repeat, signedin, mixed
    lessonsCompleted: 10, // busy 2, finished 4, repeat 2, mixed 2
    lessonsTotal: 37, // 8 learners with 4 lessons, mixed with 5, blank with none
  },
  learners: [
    listed("blank", at(2), 0, 0), // latest try; a learner with no curriculum has no reasons
    listed("busy", at(19, 8), 2, 4), // latest activity
    listed("nothing", null, 0, 4, [{ reason: "not_started" }]),
    listed("stuck", at(19, 9), 0, 4, [stuckReason]), // latest sign-in; the later lesson progress is not activity
    listed("away", SINCE, 0, 4, awayReasons), // latest try
    listed("practice", new Date(SINCE.getTime() + 1000), 0, 4),
    listed("finished", at(2), 4, 4), // only lesson progress; every lesson done, so never inactive
    listed("repeat", at(17), 2, 4),
    listed("signedin", at(18), 0, 4, [{ reason: "not_started" }]),
    listed("mixed", NOW, 2, 5), // a sign-in in the future counts as now
  ],
  modules: [
    // current: nothing, stuck, away, practice, repeat, mixed
    { ...module1, grade: beginner, curriculum: english, learners: 9, current: 6 },
    // current: busy (awarded module 1), signedin (module 1 flagged done)
    { ...module2, grade: beginner, curriculum: english, learners: 9, current: 2 },
  ],
  newawards: [
    { studentid: STUDENT.busy, earnedat: iso(at(16)), level: module1 },
    { studentid: STUDENT.finished, earnedat: iso(at(14)), level: { levelid: LEVEL.deleted, levelname: "Old module", levelorder: 5 } },
  ],
  newcertificates: [
    { studentid: STUDENT.busy, issuedat: iso(at(17)), scope: "level", scopeid: LEVEL.m1, name: "Module one" },
    { studentid: STUDENT.finished, issuedat: iso(at(15)), scope: "level", scopeid: LEVEL.deleted, name: "Old module as issued" },
  ],
});

const studentToken = (key: LearnerKey): Token => ({
  studentid: STUDENT[key],
  schooluserid: LOGIN[key],
  schoolusername: PEOPLE[key]![1],
  studentfirstname: PEOPLE[key]![0],
  schoolid: SCHOOL.x,
  organisationid: ORG.x,
  schooluserrole: SchoolRole.STUDENT,
});

/** Every field of a body as a path (`learners[].username`), translations' own keys left out. */
export const fieldsOf = (value: unknown, path = "", out = new Set<string>()): string[] => {
  if (Array.isArray(value)) {
    value.forEach((item) => fieldsOf(item, `${path}[]`, out));
  } else if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    for (const [key, item] of Object.entries(value)) {
      const field = path ? `${path}.${key}` : key;
      out.add(field);
      if (key !== "translations") fieldsOf(item, field, out);
    }
  }
  return [...out].sort();
};

const fields = (prefix: string, names: string): string[] => names.split(" ").map((name) => (prefix ? `${prefix}.${name}` : name));
const LEVEL_FIELDS = "levelid levelname levelorder";
const LESSON_FIELDS = "lessonid lessonname lessonorder";
const PERSON_FIELDS = "studentid firstname username";
const STANDING_FIELDS = "tried passed average hard results";
const RESULT_FIELDS = "studentid tries best passed lasttry";
const reasonFields = (prefix: string) => [...fields(prefix, "reason days level lesson tries best"), ...fields(`${prefix}.level`, LEVEL_FIELDS), ...fields(`${prefix}.lesson`, LESSON_FIELDS)];
const moduleFields = (prefix: string, own: string) => [
  ...fields(prefix, `${LEVEL_FIELDS} grade curriculum ${own}`.trim()),
  ...fields(`${prefix}.grade`, "gradeid gradename"),
  ...fields(`${prefix}.curriculum`, "curriculumid curriculumname"),
];
const questionFields = (prefix: string) => [
  ...fields(prefix, "number tried right question"),
  ...fields(`${prefix}.question`, "questionid templatetypeid questiontext questionheading"),
  `${prefix}.question.questionheading.headingtext`,
];
const sorted = (...lists: string[][]) => lists.flat().sort();
const quizPageFields = sorted(
  fields("", "asof class level lesson learners quizzes"),
  fields("class", "standardid standardname"),
  fields("level", LEVEL_FIELDS),
  fields("learners[]", PERSON_FIELDS),
  fields("quizzes[]", `lessonquizid lessonquizname ${STANDING_FIELDS} questions`),
  fields("quizzes[].results[]", RESULT_FIELDS),
  questionFields("quizzes[].questions[]"),
);

export function teacherPagesCases(context: () => TeacherPagesContext): void {
  describe("classes and learners", () => {
    it("lists the school's own classes, those that are not deleted, each with its learners, in natural order", async () => {
      expect(await classes()).toStrictEqual({
        asof: iso(NOW),
        classes: [
          { standardid: CLASS.k2, standardname: "ថ្នាក់ទី ២", learners: 10 },
          { standardid: CLASS.k10, standardname: "ថ្នាក់ទី ១០", learners: 0 },
          { standardid: CLASS.c2, standardname: "Class 2", learners: 1 },
          { standardid: CLASS.c10, standardname: "Class 10", learners: 5 },
        ],
      });
    });

    it("answers a class that is deleted, of another school, of another organisation or unknown as absent", async () => {
      for (const standardid of [CLASS.gone, CLASS.otherschool, CLASS.otherorg, uid(999)]) {
        expect(await outcome(() => overview(standardid))).toStrictEqual(absent);
        expect(await outcome(() => classModule(standardid, LEVEL.m1))).toStrictEqual(absent);
        expect(await outcome(() => classLesson(standardid, LESSON.l1))).toStrictEqual(absent);
        expect(await outcome(() => moduleQuiz(standardid, LEVEL.m1))).toStrictEqual(absent);
      }
    });

    it("leaves out the teacher's own account, an inactive learner, a login that is deleted, disabled, off or missing, and other schools", async () => {
      expect((await overview()).learners.map((l) => l.studentid)).toStrictEqual(CLASS_K2.map((key) => STUDENT[key]));
      const leftOut: LearnerKey[] = ["teacheraccount", "inactive", "deletedlogin", "disabledlogin", "offlogin", "nologin", "otherschool", "otherorg"];
      for (const key of leftOut) {
        expect([key, await outcome(() => learner(STUDENT[key]))]).toStrictEqual([key, absent]);
      }
      expect(await outcome(() => learner(uid(999)))).toStrictEqual(absent);
    });

    it("answers a learner whose class is deleted, or who has none, with no class, and lists them in none", async () => {
      for (const key of ["goneclass", "noclass"] as LearnerKey[]) {
        expect((await learner(STUDENT[key])).learner).toStrictEqual({ ...person(key), class: null, lastactive: null });
      }
    });
  });

  describe("the overview of a class", () => {
    it("says what happened lately, who needs a look and which modules the class takes", async () => {
      expect(await overview()).toStrictEqual(expectedOverview());
    });

    it("answers a class with no learners with nothing", async () => {
      expect(await overview(CLASS.k10)).toStrictEqual({
        asof: iso(NOW),
        recent: { days: 7, since: iso(SINCE), lessonsCompleted: 0, quizzesPassed: 0, awards: 0, certificates: 0 },
        class: { standardid: CLASS.k10, standardname: "ថ្នាក់ទី ១០" },
        totals: { learners: 0, active: 0, lessonsCompleted: 0, lessonsTotal: 0 },
        learners: [],
        modules: [],
        newawards: [],
        newcertificates: [],
      });
    });
  });

  describe("the edges of the rules", () => {
    it("counts a lesson, a first pass, an award and a certificate from the very start of the window", async () => {
      expect(await overview(CLASS.c10)).toStrictEqual({
        asof: iso(NOW),
        recent: {
          days: 7,
          since: iso(SINCE),
          // onthemark's, changed at SINCE; morning's, whose earlier points are of the day the window starts
          lessonsCompleted: 2,
          quizzesPassed: 1, // onthemark's first pass, at SINCE
          awards: 1,
          certificates: 1,
        },
        class: C10,
        totals: {
          learners: 5,
          active: 2, // morning, twice
          lessonsCompleted: 2, // morning 1, onthemark 1
          lessonsTotal: 20, // 5 learners with 4 lessons
        },
        learners: [
          listed("morning", at(14), 1, 4), // only lesson progress
          listed("onthemark", SINCE, 1, 4, [{ reason: "inactive", days: 7 }]),
          listed("resting", at(10, 14), 0, 4, [{ reason: "inactive", days: 9 }]),
          listed("twice", at(19), 0, 4),
          listed("undated", null, 0, 4),
        ],
        modules: [
          { ...module1, grade: beginner, curriculum: english, learners: 5, current: 4 },
          // current: onthemark (awarded module 1)
          { ...module2, grade: beginner, curriculum: english, learners: 5, current: 1 },
        ],
        newawards: [{ studentid: STUDENT.onthemark, earnedat: iso(SINCE), level: module1 }],
        newcertificates: [{ studentid: STUDENT.onthemark, issuedat: iso(SINCE), scope: "level", scopeid: LEVEL.m1, name: "Module one" }],
      });
    });

    it("counts whole days without activity, for a learner who has only an activity and so has started", async () => {
      const body = await learner(STUDENT.resting);
      expect(body.learner).toStrictEqual({ ...person("resting"), class: C10, lastactive: iso(at(10, 14)) });
      expect(body.reasons).toStrictEqual([{ reason: "inactive", days: 9 }]); // 9 days and 20 hours
    });

    it("takes no time from a lesson progress row with no date", async () => {
      const body = await learner(STUDENT.undated);
      expect(body.learner).toStrictEqual({ ...person("undated"), class: C10, lastactive: null });
      expect(body.reasons).toStrictEqual([]); // started, and no time to count days from
    });

    it("counts a question as right when one of its rows is right, though a later row is not", async () => {
      const body = await classLesson(CLASS.c10, LESSON.l1);
      expect(body.learners).toStrictEqual(CLASS_C10.map(person));
      expect(body.quizzes).toStrictEqual([
        {
          lessonquizid: QUIZ.q1,
          lessonquizname: "Greetings quiz",
          tried: 2,
          passed: 1,
          average: 65, // (90 + 40) / 2
          hard: false, // only 2 tried
          results: [result("onthemark", 1, 90, true, SINCE), result("twice", 1, 40, false, at(19))],
          // only twice's try has rows: two for question 1, the right one first
          questions: [
            standing(1, 1, 1, "a1"),
            standing(3, 0, 0, "a3"),
            standing(4, 0, 0, "a4"),
            standing(5, 0, 0, "a5"),
            standing(6, 0, 0, "a6"),
            standing(7, 0, 0, "a7"),
            standing(8, 0, 0, "a8"),
          ],
        },
      ]);
    });
  });

  describe("one learner", () => {
    it("answers their modules, the quizzes they tried (newest first), their awards and certificates", async () => {
      expect(await learner(STUDENT.busy)).toStrictEqual({
        asof: iso(NOW),
        learner: { ...person("busy"), class: K2, lastactive: iso(at(19, 8)) },
        totals: { lessonsCompleted: 2, lessonsTotal: 4 },
        reasons: [],
        modules: [
          { ...module1, grade: beginner, curriculum: english, lessonsCompleted: 2, lessonsTotal: 3, completed: true },
          { ...module2, grade: beginner, curriculum: english, lessonsCompleted: 0, lessonsTotal: 1, completed: false },
        ],
        quizzes: [
          { level: module2, lesson: atSchool, lessonquiz: schoolQuiz, tries: 1, best: 80, passed: true, lasttry: iso(at(18)) },
          { level: module1, lesson: family, lessonquiz: familyQuiz, tries: 2, best: 100, passed: true, lasttry: iso(at(16, 8)) },
          { level: module1, lesson: greetings, lessonquiz: greetingsQuiz, tries: 3, best: 90, passed: true, lasttry: iso(at(15)) },
        ],
        awards: [{ earnedat: iso(at(16)), level: module1, approximate: false }],
        certificates: [{ issuedat: iso(at(17)), scope: "level", scopeid: LEVEL.m1, name: "Module one" }],
      });
    });

    it("flags an approximate award, leaves out a revoked certificate, and names what is gone as it was", async () => {
      const body = await learner(STUDENT.finished);
      expect(body.awards).toStrictEqual([
        { earnedat: iso(at(19)), level: module2, approximate: true },
        { earnedat: iso(at(14)), level: { levelid: LEVEL.deleted, levelname: "Old module", levelorder: 5 }, approximate: false },
        { earnedat: iso(at(1)), level: module1, approximate: false },
      ]);
      expect(body.certificates).toStrictEqual([
        { issuedat: iso(at(15)), scope: "level", scopeid: LEVEL.deleted, name: "Old module as issued" },
        { issuedat: iso(at(3)), scope: "curriculum", scopeid: CURRICULUM.off, name: "" },
        { issuedat: iso(at(1)), scope: "grade", scopeid: GRADE.beginner, name: "Beginner" },
      ]);
      expect(body.totals).toStrictEqual({ lessonsCompleted: 4, lessonsTotal: 4 });
      expect(body.reasons).toStrictEqual([]);
    });

    it("counts a curriculum once, and only those the organisation owns that are live", async () => {
      const body = await learner(STUDENT.mixed);
      expect(body.totals).toStrictEqual({ lessonsCompleted: 2, lessonsTotal: 5 });
      expect(body.modules).toStrictEqual([
        { ...module1, grade: beginner, curriculum: english, lessonsCompleted: 1, lessonsTotal: 3, completed: false },
        { ...module2, grade: beginner, curriculum: english, lessonsCompleted: 0, lessonsTotal: 1, completed: false },
        { ...numbersModule, grade: firstSteps, curriculum: numbers, lessonsCompleted: 1, lessonsTotal: 1, completed: false },
      ]);
      // two quizzes of one lesson, each with its own id and name
      expect(body.quizzes).toStrictEqual([
        { level: numbersModule, lesson: counting, lessonquiz: countingQuiz, tries: 1, best: 100, passed: true, lasttry: iso(NOW) }, // never later than now
        { level: numbersModule, lesson: counting, lessonquiz: countingAgain, tries: 1, best: 50, passed: false, lasttry: iso(at(18)) },
      ]);
    });

    it("answers a learner with no curriculum with 0 of 0 and no reasons", async () => {
      expect(await learner(STUDENT.blank)).toStrictEqual({
        asof: iso(NOW),
        learner: { ...person("blank"), class: K2, lastactive: iso(at(2)) },
        totals: { lessonsCompleted: 0, lessonsTotal: 0 },
        reasons: [],
        modules: [],
        quizzes: [],
        awards: [],
        certificates: [],
      });
    });

    it("gives the reasons of a learner who is stuck and away, stuck first", async () => {
      const body = await learner(STUDENT.away);
      expect(body.reasons).toStrictEqual(awayReasons);
      // a module's own quiz is no lesson quiz
      expect(body.quizzes).toStrictEqual([{ level: module1, lesson: null, lessonquiz: null, tries: 3, best: 79.99, passed: false, lasttry: iso(SINCE) }]);
    });

    it("shows the numbers the learner's own pages show, for every learner of the class", async () => {
      const listedNumbers = new Map((await overview()).learners.map((l) => [l.studentid, [l.lessonsCompleted, l.lessonsTotal]]));
      const quizzesTried: Record<string, number> = {};
      for (const key of CLASS_K2) {
        const token = studentToken(key);
        const summary = await new StudentBusiness().getprogresssummary(token);
        const teacher = await learner(STUDENT[key]);
        const { lessonsCompleted, lessonsTotal } = summary.totals;
        expect([key, teacher.totals]).toStrictEqual([key, { lessonsCompleted, lessonsTotal }]);
        expect([key, listedNumbers.get(STUDENT[key])]).toStrictEqual([key, [lessonsCompleted, lessonsTotal]]);

        const levelsOfSummary = summary.curricula.flatMap((c) => c.grades.flatMap((g) => g.levels)).filter((l) => l.lessonsTotal > 0);
        const counts = (l: Row) => ({ levelid: l.levelid, lessonsCompleted: l.lessonsCompleted, lessonsTotal: l.lessonsTotal, completed: l.completed });
        expect([key, teacher.modules.map(counts)]).toStrictEqual([key, levelsOfSummary.map(counts)]);

        const own: string[] = [];
        for (const level of levelsOfSummary) {
          const activities = await new ActivityProgressBusiness().getlevelactivitiesprogress(level.levelid, token);
          const line = (lesson: string, q: Row) => `${level.levelid} ${lesson} ${q.attempts} ${q.best_percentage} ${q.status === "done"}`;
          for (const lesson of activities.lessons) {
            own.push(...lesson.quizzes.filter((q) => q.attempts > 0).map((q) => line(lesson.lessonid, q)));
          }
          if (activities.levelquiz && activities.levelquiz.attempts > 0) own.push(line("-", activities.levelquiz));
        }
        const shown = teacher.quizzes.map((q) => `${q.level.levelid} ${q.lesson?.lessonid ?? "-"} ${q.tries} ${q.best} ${q.passed}`);
        expect([key, [...shown].sort()]).toStrictEqual([key, own.sort()]);
        quizzesTried[key] = own.length;
      }
      expect(quizzesTried).toStrictEqual({ blank: 0, nothing: 0, busy: 3, stuck: 3, away: 1, practice: 1, finished: 0, repeat: 4, signedin: 0, mixed: 2 });
    });
  });

  describe("one module, one lesson and one module quiz", () => {
    it("answers every quiz of a module with the standing of the class, for the learners who take it", async () => {
      expect(await classModule(CLASS.k2, LEVEL.m1)).toStrictEqual({
        asof: iso(NOW),
        class: K2,
        level: { ...module1, grade: beginner, curriculum: english },
        learners: ENGLISH.map(person),
        lessons: [
          { ...greetings, quizzes: [{ lessonquizid: QUIZ.q1, lessonquizname: "Greetings quiz", ...quiz1 }] },
          { ...family, quizzes: [{ lessonquizid: QUIZ.q2, lessonquizname: "Family quiz", ...quiz2 }] },
          { ...atHome, quizzes: [] },
        ],
        levelquiz: module1Quiz,
      });
    });

    it("answers a module with no quiz of its own, and one with no lessons", async () => {
      expect(await classModule(CLASS.k2, LEVEL.m2)).toStrictEqual({
        asof: iso(NOW),
        class: K2,
        level: { ...module2, grade: beginner, curriculum: english },
        learners: ENGLISH.map(person),
        lessons: [{ ...atSchool, quizzes: [{ lessonquizid: QUIZ.q4, lessonquizname: "School quiz", ...quiz4 }] }],
        levelquiz: null,
      });
      expect(await classModule(CLASS.k2, LEVEL.empty)).toStrictEqual({
        asof: iso(NOW),
        class: K2,
        level: { ...emptyModule, grade: beginner, curriculum: english },
        learners: ENGLISH.map(person),
        lessons: [],
        levelquiz: null,
      });
    });

    it("lists for a module only the learners who take its curriculum", async () => {
      const body = await classModule(CLASS.k2, LEVEL.numbers);
      expect(body.learners).toStrictEqual([person("mixed")]);
      expect(body.lessons).toStrictEqual([
        {
          ...counting,
          quizzes: [
            { ...countingQuiz, tried: 1, passed: 1, average: 100, hard: false, results: [result("mixed", 1, 100, true, NOW)] },
            { ...countingAgain, tried: 1, passed: 0, average: 50, hard: false, results: [result("mixed", 1, 50, false, at(18))] },
          ],
        },
      ]);
    });

    it("gives a quiz nobody in the class tried no average", async () => {
      const body = await classModule(CLASS.c2, LEVEL.m1);
      expect(body.lessons[1].quizzes).toStrictEqual([{ lessonquizid: QUIZ.q2, lessonquizname: "Family quiz", tried: 0, passed: 0, average: null, hard: false, results: [] }]);
    });

    it("answers a lesson's quizzes with their questions, hardest first, numbered as the app serves them", async () => {
      expect(await classLesson(CLASS.k2, LESSON.l1)).toStrictEqual({
        asof: iso(NOW),
        class: K2,
        level: module1,
        lesson: greetings,
        learners: ENGLISH.map(person),
        quizzes: [{ lessonquizid: QUIZ.q1, lessonquizname: "Greetings quiz", ...quiz1, questions: quiz1Questions }],
      });
    });

    it("answers a lesson with no quiz with none", async () => {
      expect((await classLesson(CLASS.k2, LESSON.l3)).quizzes).toStrictEqual([]);
    });

    it("answers a module's own quiz with its questions", async () => {
      expect(await moduleQuiz(CLASS.k2, LEVEL.m1)).toStrictEqual({
        asof: iso(NOW),
        class: K2,
        level: module1,
        lesson: null,
        learners: ENGLISH.map(person),
        quizzes: [{ lessonquizid: null, lessonquizname: null, ...module1Quiz, questions: module1Questions }],
      });
    });

    it("answers the quiz of a module that has none as absent", async () => {
      for (const levelid of [LEVEL.m2, LEVEL.empty]) {
        expect(await outcome(() => moduleQuiz(CLASS.k2, levelid))).toStrictEqual(absent);
      }
    });

    it("answers a module or lesson that is switched off or deleted, or under one that is, as absent", async () => {
      // "Old subject" is switched off, and still in the school's list
      for (const levelid of [LEVEL.off, LEVEL.deleted, LEVEL.undergradeoff, LEVEL.undergradedeleted, LEVEL.undercurriculumoff, uid(999)]) {
        expect([levelid, await outcome(() => classModule(CLASS.k2, levelid))]).toStrictEqual([levelid, absent]);
        expect([levelid, await outcome(() => moduleQuiz(CLASS.k2, levelid))]).toStrictEqual([levelid, absent]);
      }
      for (const lessonid of [LESSON.off, LESSON.deleted, LESSON.underleveloff, LESSON.undergradeoff, LESSON.undergradedeleted, LESSON.undercurriculumoff, uid(999)]) {
        expect([lessonid, await outcome(() => classLesson(CLASS.k2, lessonid))]).toStrictEqual([lessonid, absent]);
      }
    });
  });

  describe("translations", () => {
    const km = (field: string, text: string) => ({ km: { [field]: text } });
    const module1Km = { ...module1, translations: km("levelname", "ម៉ូឌុលទី ១") };
    const greetingsKm = { ...greetings, translations: km("lessonname", "ការស្វាគមន៍") };

    it("gives every name of an overview its translations when the request asks for them", async () => {
      const body = await overview(CLASS.k2, translated());
      expect(body.modules[0]).toStrictEqual({
        ...module1Km,
        grade: { ...beginner, translations: km("gradename", "ថ្នាក់ដំបូង") },
        curriculum: { ...english, translations: km("curriculumname", "ភាសាអង់គ្លេស") },
        learners: 9,
        current: 6,
      });
      expect(body.modules[1].translations).toStrictEqual({});
      expect(body.learners.find((l) => l.studentid === STUDENT.away)!.reasons[0]).toStrictEqual({ reason: "stuck", level: module1Km, lesson: null, tries: 3, best: 79.99 });
      expect(body.newawards.map((a) => a.level.translations)).toStrictEqual([km("levelname", "ម៉ូឌុលទី ១"), {}]);
      expect(body.newcertificates.map((c) => c.translations)).toStrictEqual([km("levelname", "ម៉ូឌុលទី ១"), {}]);
    });

    it("gives a lesson's page the translations of its names and of its questions' text and heading only", async () => {
      const body = await classLesson(CLASS.k2, LESSON.l1, translated());
      expect(body.level).toStrictEqual(module1Km);
      expect(body.lesson).toStrictEqual(greetingsKm);
      expect(body.quizzes[0].translations).toStrictEqual(km("lessonquizname", "សំណួរស្វាគមន៍"));
      expect(body.quizzes[0].questions.find((q) => q.number === 1)!.question).toStrictEqual({
        ...question("a1"),
        translations: { km: { headingtext: "ការស្វាគមន៍", questiontext: "ពាក្យណាជាការស្វាគមន៍?" } },
      });
      expect(body.quizzes[0].questions.find((q) => q.number === 3)!.question).toStrictEqual({ ...question("a3"), translations: {} });
    });

    it("gives one learner's page, a module and a module quiz their translations", async () => {
      const one = await learner(STUDENT.busy, translated());
      const greetingsQuizKm = { ...greetingsQuiz, translations: km("lessonquizname", "សំណួរស្វាគមន៍") };
      expect(one.quizzes[2]).toStrictEqual({ level: module1Km, lesson: greetingsKm, lessonquiz: greetingsQuizKm, tries: 3, best: 90, passed: true, lasttry: iso(at(15)) });
      expect(one.quizzes[1].lessonquiz).toStrictEqual({ ...familyQuiz, translations: {} });
      // not asked for, there are none
      expect((await learner(STUDENT.busy)).quizzes.map((q) => q.lessonquiz)).toStrictEqual([schoolQuiz, familyQuiz, greetingsQuiz]);
      expect(one.certificates[0].translations).toStrictEqual(km("levelname", "ម៉ូឌុលទី ១"));
      const module = await classModule(CLASS.k2, LEVEL.m1, translated());
      expect(module.level.translations).toStrictEqual(km("levelname", "ម៉ូឌុលទី ១"));
      expect(module.lessons[0].translations).toStrictEqual(km("lessonname", "ការស្វាគមន៍"));
      expect(module.lessons[0].quizzes[0].translations).toStrictEqual(km("lessonquizname", "សំណួរស្វាគមន៍"));
      const quiz = await moduleQuiz(CLASS.k2, LEVEL.m1, translated());
      expect(quiz.quizzes[0].questions.map((q) => q.question.translations)).toStrictEqual([km("questiontext", "សំណួរទី ២"), {}]);
    });
  });

  describe("what an answer holds", () => {
    it("holds these fields and no others", async () => {
      expect(fieldsOf(await classes())).toStrictEqual(sorted(fields("", "asof classes"), fields("classes[]", "standardid standardname learners")));
      expect(fieldsOf(await overview())).toStrictEqual(
        sorted(
          fields("", "asof recent class totals learners modules newawards newcertificates"),
          fields("recent", "days since lessonsCompleted quizzesPassed awards certificates"),
          fields("class", "standardid standardname"),
          fields("totals", "learners active lessonsCompleted lessonsTotal"),
          fields("learners[]", `${PERSON_FIELDS} lastactive lessonsCompleted lessonsTotal reasons`),
          reasonFields("learners[].reasons[]"),
          moduleFields("modules[]", "learners current"),
          fields("newawards[]", "studentid earnedat level"),
          fields("newawards[].level", LEVEL_FIELDS),
          fields("newcertificates[]", "studentid issuedat scope scopeid name"),
        ),
      );
      const one = await learner(STUDENT.away);
      const both = [fieldsOf(one), fieldsOf(await learner(STUDENT.busy))].flat();
      expect([...new Set(both)].sort()).toStrictEqual(
        sorted(
          fields("", "asof learner totals reasons modules quizzes awards certificates"),
          fields("learner", `${PERSON_FIELDS} class lastactive`),
          fields("learner.class", "standardid standardname"),
          fields("totals", "lessonsCompleted lessonsTotal"),
          fields("reasons[]", "reason days level lesson tries best"),
          fields("reasons[].level", LEVEL_FIELDS),
          moduleFields("modules[]", "lessonsCompleted lessonsTotal completed"),
          fields("quizzes[]", "level lesson lessonquiz tries best passed lasttry"),
          fields("quizzes[].level", LEVEL_FIELDS),
          fields("quizzes[].lesson", LESSON_FIELDS),
          fields("quizzes[].lessonquiz", "lessonquizid lessonquizname"),
          fields("awards[]", "earnedat approximate level"),
          fields("awards[].level", LEVEL_FIELDS),
          fields("certificates[]", "issuedat scope scopeid name"),
        ),
      );
      expect(fieldsOf(await classModule(CLASS.k2, LEVEL.m1))).toStrictEqual(
        sorted(
          fields("", "asof class level learners lessons levelquiz"),
          fields("class", "standardid standardname"),
          moduleFields("level", ""),
          fields("learners[]", PERSON_FIELDS),
          fields("lessons[]", `${LESSON_FIELDS} quizzes`),
          fields("lessons[].quizzes[]", `lessonquizid lessonquizname ${STANDING_FIELDS}`),
          fields("lessons[].quizzes[].results[]", RESULT_FIELDS),
          fields("levelquiz", STANDING_FIELDS),
          fields("levelquiz.results[]", RESULT_FIELDS),
        ),
      );
      expect(fieldsOf(await classLesson(CLASS.k2, LESSON.l1))).toStrictEqual(sorted(quizPageFields, fields("lesson", LESSON_FIELDS)));
      expect(fieldsOf(await moduleQuiz(CLASS.k2, LEVEL.m1))).toStrictEqual(quizPageFields);
    });

    it("carries no private column of a learner, a login, a certificate or a question", async () => {
      const bodies = [
        await classes(),
        await overview(CLASS.k2, translated()),
        ...(await Promise.all(CLASS_K2.map((key) => learner(STUDENT[key], translated())))),
        await classModule(CLASS.k2, LEVEL.m1, translated()),
        await classLesson(CLASS.k2, LESSON.l1, translated()),
        await moduleQuiz(CLASS.k2, LEVEL.m1, translated()),
      ];
      const text = JSON.stringify(bodies);
      expect(PRIVATE_VALUES.filter((value) => text.includes(value))).toStrictEqual([]);
    });
  });

  describe("queries", () => {
    /** A class of its own with `size` learners, each with rows of every kind, `tries` tries at quiz 1 each. */
    const crowd = (base: number, size: number, tries: number) => {
      const standardid = uid(base);
      const rows: Record<string, Row[]> = {
        standards: [{ standardid, standardname: `Crowd ${size}`, schoolid: SCHOOL.x, isdeleted: false }],
        schoolusers: [],
        students: [],
        rpiuseraccess: [],
        studentactives: [],
        studentprogress: [],
        studentprogressquestions: [],
        studentlessonsprogress: [],
        studentpoints: [],
        studentawards: [],
        studentcertificates: [],
      };
      for (let n = 1; n <= size; n += 1) {
        const studentid = uid(base + n);
        const login = uid(base + 500 + n);
        const { schooluser, student } = learnerRows({
          studentid,
          schooluserid: login,
          username: `crowd${base}-${n}`,
          firstname: `ក្រុម ${n}`,
          standard: standardid,
          curriculumids: [CURRICULUM.english],
        });
        rows.schoolusers.push(schooluser);
        rows.students.push(student);
        rows.rpiuseraccess.push(signInRow(login, at(18)));
        rows.studentactives.push(activityRow(studentid, at(18)));
        for (let t = 0; t < tries; t += 1) {
          const id = nextId();
          rows.studentprogress.push(tryRow(studentid, 2, QUIZ.q1, 10 + t, at(15, t), id));
          rows.studentprogressquestions.push(answerRow(id, ATTACH.a1, t % 2 === 0));
        }
        rows.studentprogress.push(tryRow(studentid, 3, LEVEL.m1, 90, at(16)));
        // the larger class tries more quizzes too, so that an answer about one of its learners has more entries
        if (size > 3) rows.studentprogress.push(tryRow(studentid, 2, QUIZ.q2, 10, at(15)), tryRow(studentid, 2, QUIZ.q4, 10, at(15)));
        rows.studentlessonsprogress.push(lessonRow(studentid, LESSON.l1, LEVEL.m1, at(16), { completed: true }));
        rows.studentpoints.push(pointsRow(studentid, LESSON.l1, LEVEL.m1, at(5), 10));
        rows.studentawards.push(awardRow(studentid, LEVEL.m1, at(16)));
        rows.studentcertificates.push(certificateRow(studentid, "level", LEVEL.m1, at(16), "Module one as issued"));
      }
      return { standardid, first: uid(base + 1), rows };
    };

    it("asks the same number of queries for 3 learners and for 30, who tried more quizzes", async () => {
      const { queries, insert } = context();
      // both are stuck on quiz 1, so both answers have the same kinds of thing to name
      const small = crowd(10000, 3, 3);
      const big = crowd(20000, 30, 8);
      const classesBefore = await queries(classes);
      await insert(small.rows);
      await insert(big.rows);
      expect(await queries(classes)).toBe(classesBefore);

      const count = async (standardid: string, first: string) => [
        await queries(() => overview(standardid, translated())),
        await queries(() => learner(first, translated())),
        await queries(() => classModule(standardid, LEVEL.m1, translated())),
        await queries(() => classLesson(standardid, LESSON.l1, translated())),
        await queries(() => moduleQuiz(standardid, LEVEL.m1, translated())),
        await queries(() => overview(standardid)),
        await queries(() => learner(first)),
        await queries(() => classModule(standardid, LEVEL.m1)),
        await queries(() => classLesson(standardid, LESSON.l1)),
        await queries(() => moduleQuiz(standardid, LEVEL.m1)),
      ];
      // every read of an answer is made for both classes: each has rows of every kind
      expect((await overview(big.standardid)).recent).toStrictEqual({ days: 7, since: iso(SINCE), lessonsCompleted: 30, quizzesPassed: 30, awards: 30, certificates: 30 });
      expect((await overview(small.standardid)).recent).toStrictEqual({ days: 7, since: iso(SINCE), lessonsCompleted: 3, quizzesPassed: 3, awards: 3, certificates: 3 });
      const ofSmall = await count(small.standardid, small.first);
      expect(await count(big.standardid, big.first)).toStrictEqual(ofSmall);
    });
  });
}
