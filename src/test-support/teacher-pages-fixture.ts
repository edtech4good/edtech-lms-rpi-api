import { sourceHash } from "src/constants/content-translations";
import { SchoolRole } from "src/models/enums/school.role.enum";
import type { Token } from "src/models/token.model";

/**
 * The rows the teacher pages are computed from, for one organisation with two schools and for a second
 * organisation. The same rows are loaded into an in-memory stand-in of the models (teacher-pages.spec.ts) and into a
 * throwaway database (teacher-pages.db.spec.ts). Every name is invented.
 *
 * "Now" is 20 March 2026, 10:00 UTC, so "lately" (7 times 24 hours) starts on 13 March at 10:00 UTC.
 *
 * ## Content of the organisation
 *
 * Curriculum "English" (in the school's list): grade "Beginner" with
 *   module 1: lessons 1 (quiz 1), 2 (quiz 2, and a quiz with no question a learner can be shown), 3 (no quiz);
 *             a module quiz; lesson 1 also has a quiz that is switched off
 *   module 2: lesson 4 (quiz 4); a switched-off lesson; no module quiz
 *   module 3: no lessons
 *   a switched-off module with a lesson, and a deleted module with none
 *   a deleted lesson in module 2;
 * and a switched-off grade and a deleted grade, each with a module and a lesson.
 * Curriculum "Old subject" is switched off and still in the school's list: a grade, a module and a lesson.
 * Curriculum "Numbers" (the organisation's, not in the school's list): one module, lesson "Counting" with two quizzes.
 *
 * ## Learners of the class "ថ្នាក់ទី ២" (in the order a teacher page lists them)
 *
 * blank      no first name, no curriculum (0 of 0); failed tries of a quiz of a module they do not take
 * busy       two lessons done (one of them lately), passes, a level award and a certificate
 * nothing    nothing at all; is_teacher_acc is NULL; the same first name as `busy`, so the username orders the two
 * stuck      two quizzes with three or more tries and no pass
 * away       three failed module quiz tries, the last one exactly 7 times 24 hours ago
 * practice   a practice try one second less than 7 times 24 hours ago, and an old pass of quiz 4
 * finished   every lesson, long ago, and nothing but that lesson progress; awards (one of a deleted module, one approximate) and certificates
 * repeat     a lesson done lately that was already finished on an earlier day, another that was not
 * signedin   has only signed in; a level flag
 * mixed      curricula: one twice, another organisation's, a switched-off one, one outside the school's list
 *
 * ## Learners of the class "Class 10", each at an edge of a rule
 *
 * morning    lesson 1 done lately, with points of it on the day "lately" starts, before the hour it starts
 * onthemark  lesson 1, the first pass of quiz 1, an award and a certificate, each at the very start of "lately"
 * resting    nothing but an activity, 9 days and 20 hours ago
 * twice      a try of quiz 1 with two rows for one question, the right one first
 * undated    nothing but a lesson progress row with no date
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const NOW = new Date("2026-03-20T10:00:00.000Z");
export const SINCE = new Date("2026-03-13T10:00:00.000Z");
/** A time of March 2026, in UTC. */
export const at = (day: number, hour = 12, minute = 0, second = 0): Date => new Date(Date.UTC(2026, 2, day, hour, minute, second));

export const uid = (n: number): string => `7e000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const ORG = { x: uid(1), y: uid(2) };
export const SCHOOL = { x: uid(11), x2: uid(12), y: uid(13) };
export const CLASS = { k2: uid(21), k10: uid(22), c2: uid(23), c10: uid(24), gone: uid(25), otherschool: uid(26), otherorg: uid(27) };
export const CURRICULUM = { english: uid(31), numbers: uid(32), off: uid(33), foreign: uid(34) };
export const GRADE = { beginner: uid(41), off: uid(42), numbers: uid(43), foreign: uid(44), curriculumoff: uid(141), deleted: uid(142) };
export const LEVEL = { m1: uid(51), m2: uid(52), empty: uid(53), off: uid(54), deleted: uid(55), undergradeoff: uid(56), numbers: uid(57), foreign: uid(58), undercurriculumoff: uid(143), undergradedeleted: uid(144) };
export const LESSON = { l1: uid(61), l2: uid(62), l3: uid(63), l4: uid(64), off: uid(65), underleveloff: uid(66), undergradeoff: uid(67), counting: uid(68), foreign: uid(69), deleted: uid(145), undercurriculumoff: uid(146), undergradedeleted: uid(147) };
export const QUIZ = { q1: uid(71), q2: uid(72), q2empty: uid(73), q4: uid(74), q1off: uid(75), counting: uid(76), countingagain: uid(77) };
export const PRACTICE = uid(78);
/** The questions of quiz 1 (`a…`) and of module 1's quiz (`m…`); `hidden` is of a type no app can show. */
export const QUESTION = { a1: uid(81), hidden: uid(82), a3: uid(83), off: uid(84), a4: uid(85), a5: uid(86), a6: uid(87), a7: uid(88), a8: uid(89), m1: uid(90), m2: uid(91), q2: uid(92), q4: uid(93), counting: uid(94) };

const LEARNERS = ["blank", "nothing", "busy", "stuck", "away", "practice", "finished", "repeat", "signedin", "mixed", "other", "goneclass", "noclass", "teacheraccount", "inactive", "deletedlogin", "disabledlogin", "offlogin", "nologin", "otherschool", "otherorg", "morning", "onthemark", "resting", "twice", "undated"] as const;
export type LearnerKey = (typeof LEARNERS)[number];
export const STUDENT = Object.fromEntries(LEARNERS.map((key, n) => [key, uid(201 + n)])) as Record<LearnerKey, string>;
export const LOGIN = Object.fromEntries(LEARNERS.map((key, n) => [key, uid(301 + n)])) as Record<LearnerKey, string>;

/** A teacher of the school `x`. */
export const TEACHER: Token = {
  studentid: uid(400),
  schooluserid: uid(401),
  schoolusername: "teacher.one",
  studentfirstname: "Teacher",
  schoolid: SCHOOL.x,
  organisationid: ORG.x,
  schooluserrole: SchoolRole.TEACHER,
};

/** Values that no teacher page may carry: each is found by searching a body for it. */
export const PRIVATE_VALUES = [
  "zz-lastname",
  "zz-mother",
  "zz-father",
  "zz-contact",
  "1999-09-09",
  "1998-08-08",
  "1997-07-07",
  "zz-city",
  "zz-country",
  "zz-state",
  "zz-photo",
  "zz-family",
  "zz-schooltype",
  "zz-passwordhash",
  "zz-ip",
  "ZZZZ-",
  "zz-checkurl",
  "zz-option",
  "zz-feedback",
  "zz-identifier",
  "zz-tag",
];

const privateColumns = (): Row => ({
  studentlastname: "zz-lastname",
  mothername: "zz-mother",
  fathername: "zz-father",
  contact: "zz-contact",
  dateofbirth: new Date("1999-09-09T00:00:00.000Z"),
  dateofjoin: new Date("1998-08-08T00:00:00.000Z"),
  genderid: 2,
  city: "zz-city",
  country: "zz-country",
  state: "zz-state",
  profileimage: "zz-photo.png",
  familyname: "zz-family",
  schooltype: "zz-schooltype",
  wg_seeing: 1,
  wg_hearing: 2,
  wg_walking: 3,
  wg_remembering: 4,
  wg_selfcare: 1,
  wg_communicating: 2,
  wg_source: 1,
  wg_collected_at: new Date("1997-07-07T00:00:00.000Z"),
});

export interface LearnerSpec {
  studentid: string;
  schooluserid: string;
  username: string;
  firstname: string;
  standard: string | null;
  schoolid?: string;
  curriculumids?: string[];
  student?: Row;
  login?: Row;
}

/** A learner's two rows. */
export const learnerRows = (spec: LearnerSpec): { schooluser: Row; student: Row } => ({
  schooluser: {
    schooluserid: spec.schooluserid,
    schoolusername: spec.username,
    schooluserpasswordhash: "zz-passwordhash",
    schooluserrole: SchoolRole.STUDENT,
    schooluserstatus: true,
    isdisabled: false,
    isdeleted: false,
    schoolid: spec.schoolid ?? SCHOOL.x,
    ...spec.login,
  },
  student: {
    studentid: spec.studentid,
    studentfirstname: spec.firstname,
    standard: spec.standard,
    curriculumid: CURRICULUM.english,
    curriculumids: spec.curriculumids ?? [CURRICULUM.english],
    schooluserid: spec.schooluserid,
    schoolid: spec.schoolid ?? SCHOOL.x,
    isactive: true,
    is_teacher_acc: false,
    ...privateColumns(),
    ...spec.student,
  },
});

let serial = 5000;
/** A row id of the rows that need no name. */
export const nextId = (): string => uid((serial += 1));

/** One try (`progresstype` 1 practice, 2 lesson quiz, 3 module quiz). */
export const tryRow = (studentid: string, progresstype: number, referenceid: string, resultpercentage: number, starttime: Date, studentprogressid = nextId()): Row => ({
  studentprogressid,
  studentid,
  studentprogressreferenceid: referenceid,
  progresstype,
  resultpercentage,
  starttime,
  ispass: false,
});

export const answerRow = (studentprogressid: string, referencequestionid: string, iscorrect: boolean): Row => ({
  studentprogressquestionid: nextId(),
  studentprogressid,
  referencequestionid,
  iscorrect,
  answer: null,
});

export const lessonRow = (studentid: string, lessonid: string, levelid: string, lastupdated: Date, values: Row): Row => ({
  studentlessonprogressid: nextId(),
  studentid,
  lessonid,
  levelid,
  gradeid: levelid === LEVEL.numbers ? GRADE.numbers : GRADE.beginner,
  curid: levelid === LEVEL.numbers ? CURRICULUM.numbers : CURRICULUM.english,
  completed: false,
  progress: 0,
  lastupdated,
  ...values,
});

export const pointsRow = (studentid: string, lessonid: string, levelid: string, created_at: Date, lessonpoints: number): Row => ({
  studentpointid: nextId(),
  studentid,
  levelid,
  lessonid,
  created_at,
  lessonpoints,
  gradepoints: 0,
  levelpoints: 0,
  levelquizscores: 0,
  learningpoints: 0,
  practicepoints: 0,
  quizpoints: 0,
  scores: 0,
  totalgradepoints: 0,
  totallevelpoints: 0,
  totallearningpoints: 0,
  totalpracticepoints: 0,
  totalquizpoints: 0,
});

export const signInRow = (userid: string, logintime: Date): Row => ({ rpiuseraccessid: nextId(), userid, logintime, ipaddress: "zz-ip", status: 1 });
export const activityRow = (studentid: string, created_at: Date): Row => ({ studentactiveid: nextId(), studentid, referenceid: PRACTICE, referencetype: 1, created_at });

export const awardRow = (studentid: string, levelid: string, earnedat: Date, approximate = false): Row => ({
  studentawardid: nextId(),
  studentid,
  levelid,
  gradeid: GRADE.beginner,
  curid: CURRICULUM.english,
  earnedat,
  earnedat_approximate: approximate,
});

let codes = 0;
export const certificateRow = (studentid: string, scope: string, scopeid: string, issuedat: Date, scopename: string | undefined, revokedat: Date | null = null): Row => ({
  certificateid: nextId(),
  shortcode: `ZZZZ-${String((codes += 1)).padStart(4, "0")}`,
  studentid,
  curriculumid: CURRICULUM.english,
  scope,
  scopeid,
  issuedat,
  revokedat,
  snapshot: { ...(scopename === undefined ? {} : { scopename }), learnername: "zz-lastname zz-family" },
  checkurl: "https://example.invalid/zz-checkurl",
});

const questionRow = (questionid: string, templatetypeid: number, questiontext: string, headingtext: string): Row => ({
  questionid,
  templatetypeid,
  questiontext,
  questionheading: { headingfile: null, headingtext },
  questionoptions: [{ questionoptionid: uid(900), questionoptiontext: "zz-option", questionoptionsequence: 1, questionoptioniscorrect: true }],
  questiondistractors: [],
  questionfeedback: { correctmessage: "zz-feedback", incorrectmessage: "zz-feedback" },
  questiontags: ["zz-tag"],
  questionidentifier: `zz-identifier-${questionid.slice(-4)}`,
  questionstatus: true,
  isdeleted: false,
  organisationid: ORG.x,
});

/** The text of each question, as the answers are expected to carry it. */
export const QUESTION_TEXT: Record<keyof typeof QUESTION, [string, string]> = {
  a1: ["Which word is a greeting?", "Greetings"],
  hidden: ["A question no app can show", "Hidden"],
  a3: ["សួស្តី means what?", "ពាក្យ"],
  off: ["A question that is switched off", "Off"],
  a4: ["Say goodbye", "Farewell"],
  a5: ["Choose the picture", "Pictures"],
  a6: ["Write your name", "Names"],
  a7: ["Listen and choose", "Listening"],
  a8: ["Match the words", "Matching"],
  m1: ["Module question one", "Module one"],
  m2: ["Module question two", "Module two"],
  q2: ["Quiz two question", "Two"],
  q4: ["Quiz four question", "Four"],
  counting: ["How many?", "Counting"],
};

const attach = (n: number, lessonquizid: string, key: keyof typeof QUESTION, order: number, status = true): Row => ({
  lessonquizquestionid: uid(100 + n),
  lessonquizid,
  questionid: QUESTION[key],
  lessonquizquestionorder: order,
  lessonquizquestionstatus: status,
});
/** The rows that put quiz 1's questions in it, by question. */
export const ATTACH = { a1: uid(101), hidden: uid(102), a3: uid(103), off: uid(104), a4: uid(105), a5: uid(106), a6: uid(107), a7: uid(108), a8: uid(109) };
export const MODULE_ATTACH = { m1: uid(131), m2: uid(132) };

const translation = (tablename: string, rowid: string, field: string, base: string, text: string, subkey = ""): Row => ({
  translationid: nextId(),
  organisationid: ORG.x,
  tablename,
  rowid,
  field,
  subkey,
  language: "km",
  text,
  sourcehash: sourceHash(base),
  lastupdated: at(1),
});

/** The rows of every table the teacher pages read, parents before children. */
export const fixtureRows = (): Record<string, Row[]> => {
  const learners = [
    { key: "blank", firstname: " ", username: "zed09", standard: CLASS.k2, curriculumids: [] },
    { key: "nothing", firstname: "ចន្ទា", username: "chanta09", standard: CLASS.k2, student: { is_teacher_acc: null } },
    { key: "busy", firstname: "ចន្ទា", username: "chanta01", standard: CLASS.k2 },
    { key: "stuck", firstname: "ដារ៉ា", username: "dara02", standard: CLASS.k2 },
    { key: "away", firstname: "បូផា", username: "bopha03", standard: CLASS.k2 },
    { key: "practice", firstname: "ពិសិដ្ឋ", username: "pisit06", standard: CLASS.k2 },
    { key: "finished", firstname: "មករា", username: "makara07", standard: CLASS.k2 },
    { key: "repeat", firstname: "រតនា", username: "ratana04", standard: CLASS.k2 },
    { key: "signedin", firstname: "វណ្ណា", username: "vanna05", standard: CLASS.k2 },
    { key: "mixed", firstname: "Sophal", username: "sophal10", standard: CLASS.k2, curriculumids: [CURRICULUM.english, CURRICULUM.english, CURRICULUM.foreign, CURRICULUM.off, CURRICULUM.numbers] },
    { key: "other", firstname: "Vibol", username: "vibol11", standard: CLASS.c2 },
    { key: "goneclass", firstname: "Kosal", username: "kosal12", standard: CLASS.gone },
    { key: "noclass", firstname: "Nary", username: "nary13", standard: null },
    // the learners who cannot be listed in a class
    { key: "teacheraccount", firstname: "Srey", username: "srey14", standard: CLASS.k2, student: { is_teacher_acc: true } },
    { key: "inactive", firstname: "Rithy", username: "rithy15", standard: CLASS.k2, student: { isactive: false } },
    { key: "deletedlogin", firstname: "Sovan", username: "sovan16", standard: CLASS.k2, login: { isdeleted: true } },
    { key: "disabledlogin", firstname: "Pich", username: "pich17", standard: CLASS.k2, login: { isdisabled: true } },
    { key: "offlogin", firstname: "Leap", username: "leap18", standard: CLASS.k2, login: { schooluserstatus: false } },
    { key: "nologin", firstname: "Malis", username: "malis19", standard: CLASS.k2 },
    { key: "otherschool", firstname: "Theary", username: "theary20", standard: CLASS.k2, schoolid: SCHOOL.x2 },
    { key: "otherorg", firstname: "Visal", username: "visal21", standard: CLASS.k2, schoolid: SCHOOL.y },
    // the learners at the edges of a rule
    { key: "morning", firstname: "Davy", username: "davy22", standard: CLASS.c10 },
    { key: "onthemark", firstname: "Kiri", username: "kiri23", standard: CLASS.c10 },
    { key: "resting", firstname: "Nita", username: "nita24", standard: CLASS.c10 },
    { key: "twice", firstname: "Oudom", username: "oudom25", standard: CLASS.c10 },
    { key: "undated", firstname: "Rasmey", username: "rasmey26", standard: CLASS.c10 },
  ].map((l) => {
    const key = l.key as LearnerKey;
    return learnerRows({ ...l, studentid: STUDENT[key], schooluserid: LOGIN[key] });
  });

  const curriculum = (curriculumid: string, curriculumname: string, organisationid: string, curriculumstatus = true): Row => ({
    curriculumid,
    curriculumname,
    curriculumstatus,
    isdeleted: false,
    organisationid,
  });
  const grade = (gradeid: string, curriculumid: string, gradename: string, gradeorder: number, gradestatus = true): Row => ({ gradeid, curriculumid, gradename, gradeorder, gradestatus, isdeleted: false });
  const level = (levelid: string, gradeid: string, levelname: string, levelorder: number, values: Row = {}): Row => ({ levelid, gradeid, levelname, levelorder, levelstatus: true, isdeleted: false, ...values });
  const lesson = (lessonid: string, levelid: string, lessonname: string, lessonorder: number, values: Row = {}): Row => ({
    lessonid,
    levelid,
    lessonname,
    lessonorder,
    lessonstatus: true,
    isdeleted: false,
    total_points: 100,
    passing_points: 80,
    ...values,
  });
  const quiz = (lessonquizid: string, lessonid: string, lessonquizname: string, lessonquizorder: number, lessonquizstatus = true): Row => ({
    lessonquizid,
    lessonid,
    lessonquizname,
    lessonquizorder,
    lessonquizstatus,
    lessonquizdescription: "A quiz",
  });

  const S = STUDENT;
  const k = (n: number) => uid(600 + n); // ids of the tries whose answers are recorded
  const tries = [
    // quiz 1
    tryRow(S.busy, 2, QUIZ.q1, 50, at(1)),
    tryRow(S.busy, 2, QUIZ.q1, 80, at(14), k(1)),
    tryRow(S.busy, 2, QUIZ.q1, 90, at(15), k(2)),
    tryRow(S.stuck, 2, QUIZ.q1, 10, at(11)),
    tryRow(S.stuck, 2, QUIZ.q1, 20, at(12)),
    tryRow(S.stuck, 2, QUIZ.q1, 30, at(13, 9), k(3)),
    // the earlier try has the higher id: the start decides which is the latest
    tryRow(S.repeat, 2, QUIZ.q1, 20, at(16, 11), k(5)),
    tryRow(S.repeat, 2, QUIZ.q1, 61, at(16), k(4)),
    // quiz 2
    tryRow(S.busy, 2, QUIZ.q2, 100, at(1, 13)),
    tryRow(S.busy, 2, QUIZ.q2, 100, at(16, 8)),
    tryRow(S.stuck, 2, QUIZ.q2, 0, at(12, 13)),
    tryRow(S.repeat, 2, QUIZ.q2, 10, at(14)),
    tryRow(S.repeat, 2, QUIZ.q2, 80, at(16, 13)),
    tryRow(S.repeat, 2, QUIZ.q2, 30, at(17)),
    // quiz 4
    tryRow(S.stuck, 2, QUIZ.q4, 40, at(8)),
    tryRow(S.stuck, 2, QUIZ.q4, 50, at(9)),
    tryRow(S.stuck, 2, QUIZ.q4, 60, at(10)),
    tryRow(S.stuck, 2, QUIZ.q4, 70, at(11, 13)),
    tryRow(S.busy, 2, QUIZ.q4, 80, at(18)),
    tryRow(S.repeat, 2, QUIZ.q4, 100, at(2)),
    tryRow(S.practice, 2, QUIZ.q4, 95, at(1)),
    // module 1's quiz
    tryRow(S.away, 3, LEVEL.m1, 0, at(11)),
    tryRow(S.away, 3, LEVEL.m1, 50, at(12)),
    tryRow(S.away, 3, LEVEL.m1, 79.99, SINCE, k(6)),
    tryRow(S.repeat, 3, LEVEL.m1, 50.01, at(15), k(7)),
    // "Numbers"
    tryRow(S.mixed, 2, QUIZ.counting, 100, at(25)), // a device whose clock is ahead
    tryRow(S.mixed, 2, QUIZ.countingagain, 50, at(18)),
    // a practice try
    tryRow(S.practice, 1, PRACTICE, 40, new Date(SINCE.getTime() + 1000)),
    // a learner who does not take the module
    tryRow(S.blank, 2, QUIZ.q1, 0, at(2, 10)),
    tryRow(S.blank, 2, QUIZ.q1, 0, at(2, 11)),
    tryRow(S.blank, 2, QUIZ.q1, 0, at(2), k(8)),
    // learners who are not in the class's list
    tryRow(S.teacheraccount, 2, QUIZ.q1, 100, at(19), k(9)),
    tryRow(S.inactive, 2, QUIZ.q1, 0, at(19)),
    tryRow(S.otherschool, 2, QUIZ.q1, 100, at(19)),
    tryRow(S.otherorg, 2, QUIZ.q1, 100, at(19)),
    tryRow(S.other, 2, QUIZ.q1, 100, at(19)),
    // "Class 10"
    tryRow(S.onthemark, 2, QUIZ.q1, 90, SINCE),
    tryRow(S.twice, 2, QUIZ.q1, 40, at(19), k(10)),
  ];

  const yes = true;
  const no = false;
  const answers = [
    // busy: the latest try decides (the earlier one is not counted), and one of two rows being right is right
    answerRow(k(1), ATTACH.a1, no),
    answerRow(k(1), ATTACH.a5, yes),
    answerRow(k(2), ATTACH.a1, yes),
    answerRow(k(2), ATTACH.a3, no),
    answerRow(k(2), ATTACH.a3, yes),
    answerRow(k(2), ATTACH.a4, yes),
    answerRow(k(2), ATTACH.hidden, yes),
    // stuck
    answerRow(k(3), ATTACH.a1, no),
    answerRow(k(3), ATTACH.a3, no),
    answerRow(k(3), ATTACH.a4, no),
    answerRow(k(3), ATTACH.a6, no),
    answerRow(k(3), ATTACH.a7, no),
    // repeat: the earlier of the two tries does not count
    answerRow(k(5), ATTACH.a5, yes),
    answerRow(k(4), ATTACH.a1, no),
    answerRow(k(4), ATTACH.a4, yes),
    answerRow(k(4), ATTACH.a7, no),
    // not takers, and not in the list
    answerRow(k(8), ATTACH.a8, yes),
    answerRow(k(9), ATTACH.a8, yes),
    // module 1's quiz
    answerRow(k(6), MODULE_ATTACH.m1, yes),
    answerRow(k(6), MODULE_ATTACH.m2, no),
    answerRow(k(7), MODULE_ATTACH.m1, no),
    answerRow(k(7), MODULE_ATTACH.m2, no),
    // "Class 10": two rows for one question of one try, the right one first
    answerRow(k(10), ATTACH.a1, yes),
    answerRow(k(10), ATTACH.a1, no),
  ];

  return {
    organisations: [
      { organisationid: ORG.x, organisationname: "Teacher pages organisation", organisationcode: "tp-x", organisationstatus: true, isdeleted: false, contentlanguage: "en" },
      { organisationid: ORG.y, organisationname: "Teacher pages other organisation", organisationcode: "tp-y", organisationstatus: true, isdeleted: false, contentlanguage: "en" },
    ],
    schools: [
      { schoolid: SCHOOL.x, schoolname: "Lotus Primary", curriculums: [CURRICULUM.english, CURRICULUM.off], organisationid: ORG.x, isdeleted: false },
      { schoolid: SCHOOL.x2, schoolname: "River Primary", curriculums: [CURRICULUM.english], organisationid: ORG.x, isdeleted: false },
      { schoolid: SCHOOL.y, schoolname: "Hill Primary", curriculums: [CURRICULUM.foreign], organisationid: ORG.y, isdeleted: false },
    ],
    standards: [
      { standardid: CLASS.c10, standardname: "Class 10", schoolid: SCHOOL.x, isdeleted: false },
      { standardid: CLASS.k10, standardname: "ថ្នាក់ទី ១០", schoolid: SCHOOL.x, isdeleted: false },
      { standardid: CLASS.gone, standardname: "Class 1", schoolid: SCHOOL.x, isdeleted: true },
      { standardid: CLASS.c2, standardname: "Class 2", schoolid: SCHOOL.x, isdeleted: false },
      { standardid: CLASS.k2, standardname: "ថ្នាក់ទី ២", schoolid: SCHOOL.x, isdeleted: false },
      { standardid: CLASS.otherschool, standardname: "Class 4", schoolid: SCHOOL.x2, isdeleted: false },
      { standardid: CLASS.otherorg, standardname: "Class 5", schoolid: SCHOOL.y, isdeleted: false },
    ],
    curriculums: [
      curriculum(CURRICULUM.english, "English", ORG.x),
      curriculum(CURRICULUM.numbers, "Numbers", ORG.x),
      curriculum(CURRICULUM.off, "Old subject", ORG.x, false),
      curriculum(CURRICULUM.foreign, "Another subject", ORG.y),
    ],
    grades: [
      grade(GRADE.beginner, CURRICULUM.english, "Beginner", 1),
      grade(GRADE.off, CURRICULUM.english, "Advanced", 2, false),
      grade(GRADE.numbers, CURRICULUM.numbers, "First steps", 1),
      grade(GRADE.foreign, CURRICULUM.foreign, "Their grade", 1),
      grade(GRADE.curriculumoff, CURRICULUM.off, "Old grade", 1),
      { ...grade(GRADE.deleted, CURRICULUM.english, "Removed grade", 3), isdeleted: true },
    ],
    levels: [
      level(LEVEL.m1, GRADE.beginner, "Module one", 1),
      level(LEVEL.m2, GRADE.beginner, "Module two", 2),
      level(LEVEL.empty, GRADE.beginner, "Module three", 3),
      level(LEVEL.off, GRADE.beginner, "Module four", 4, { levelstatus: false }),
      level(LEVEL.deleted, GRADE.beginner, "Old module", 5, { isdeleted: true }),
      level(LEVEL.undergradeoff, GRADE.off, "Module nine", 1),
      level(LEVEL.numbers, GRADE.numbers, "Numbers one", 1),
      level(LEVEL.foreign, GRADE.foreign, "Their module", 1),
      level(LEVEL.undercurriculumoff, GRADE.curriculumoff, "Old subject one", 1),
      level(LEVEL.undergradedeleted, GRADE.deleted, "Module ten", 1),
    ],
    lessons: [
      lesson(LESSON.l3, LEVEL.m1, "Numbers at home", 3),
      lesson(LESSON.l1, LEVEL.m1, "Greetings", 1),
      lesson(LESSON.l2, LEVEL.m1, "Family words", 2, { passing_points: null }),
      lesson(LESSON.l4, LEVEL.m2, "At school", 1),
      lesson(LESSON.off, LEVEL.m2, "Switched off", 2, { lessonstatus: false }),
      lesson(LESSON.underleveloff, LEVEL.off, "In a module that is off", 1),
      lesson(LESSON.undergradeoff, LEVEL.undergradeoff, "In a grade that is off", 1),
      lesson(LESSON.counting, LEVEL.numbers, "Counting", 1, { passing_points: 10 }),
      lesson(LESSON.foreign, LEVEL.foreign, "Their lesson", 1),
      lesson(LESSON.deleted, LEVEL.m2, "Removed", 3, { isdeleted: true }),
      lesson(LESSON.undercurriculumoff, LEVEL.undercurriculumoff, "In a subject that is off", 1),
      lesson(LESSON.undergradedeleted, LEVEL.undergradedeleted, "In a grade that is deleted", 1),
    ],
    lessonquizzes: [
      quiz(QUIZ.q1, LESSON.l1, "Greetings quiz", 1),
      quiz(QUIZ.q1off, LESSON.l1, "Switched off quiz", 2, false),
      quiz(QUIZ.q2, LESSON.l2, "Family quiz", 1),
      quiz(QUIZ.q2empty, LESSON.l2, "Nothing to show", 2),
      quiz(QUIZ.q4, LESSON.l4, "School quiz", 1),
      quiz(QUIZ.counting, LESSON.counting, "Counting quiz", 1),
      quiz(QUIZ.countingagain, LESSON.counting, "Counting again", 2),
    ],
    questions: (Object.keys(QUESTION) as Array<keyof typeof QUESTION>).map((key) => questionRow(QUESTION[key], key === "hidden" ? 9 : 1, QUESTION_TEXT[key][0], QUESTION_TEXT[key][1])),
    lessonquizquestions: [
      attach(8, QUIZ.q1, "a7", 7),
      attach(1, QUIZ.q1, "a1", 1),
      // the same order: the lower row id comes first
      attach(3, QUIZ.q1, "a3", 2),
      attach(2, QUIZ.q1, "hidden", 2),
      attach(4, QUIZ.q1, "off", 3, false),
      attach(5, QUIZ.q1, "a4", 4),
      attach(6, QUIZ.q1, "a5", 5),
      attach(7, QUIZ.q1, "a6", 6),
      attach(9, QUIZ.q1, "a8", 8),
      attach(10, QUIZ.q1off, "a1", 1),
      attach(11, QUIZ.q2, "q2", 1),
      attach(12, QUIZ.q2empty, "hidden", 1),
      attach(13, QUIZ.q4, "q4", 1),
      attach(14, QUIZ.counting, "counting", 1),
      attach(15, QUIZ.countingagain, "counting", 1),
    ],
    levelquizquestions: [
      { levelquizquestionid: MODULE_ATTACH.m2, levelid: LEVEL.m1, questionid: QUESTION.m2, levelquizquestionorder: 2, levelquizquestionstatus: true },
      { levelquizquestionid: MODULE_ATTACH.m1, levelid: LEVEL.m1, questionid: QUESTION.m1, levelquizquestionorder: 1, levelquizquestionstatus: true },
    ],
    schoolusers: learners.filter((l) => l.student.studentid !== STUDENT.nologin).map((l) => l.schooluser),
    students: learners.map((l) => l.student),
    rpiuseraccess: [
      signInRow(LOGIN.busy, at(12)),
      signInRow(LOGIN.stuck, at(19, 9)),
      signInRow(LOGIN.stuck, at(3)),
      signInRow(LOGIN.signedin, at(18)),
      signInRow(LOGIN.blank, at(1)),
      signInRow(LOGIN.mixed, at(25)), // a device whose clock is ahead
    ],
    studentactives: [activityRow(S.busy, at(19, 8)), activityRow(S.away, at(5)), activityRow(S.resting, at(10, 14))],
    studentprogress: tries,
    studentprogressquestions: answers,
    studentlessonsprogress: [
      lessonRow(S.busy, LESSON.l1, LEVEL.m1, at(15), { completed: true, progress: 100 }),
      lessonRow(S.busy, LESSON.l2, LEVEL.m1, at(2), { progress: 100 }),
      lessonRow(S.stuck, LESSON.l1, LEVEL.m1, at(19, 23), { progress: 10 }), // later than the sign-in: not counted as activity
      lessonRow(S.repeat, LESSON.l1, LEVEL.m1, at(14), { completed: true }),
      lessonRow(S.repeat, LESSON.l2, LEVEL.m1, at(16), { completed: true }),
      lessonRow(S.finished, LESSON.l1, LEVEL.m1, at(1), { completed: true }),
      lessonRow(S.finished, LESSON.l2, LEVEL.m1, at(1), { completed: true }),
      lessonRow(S.finished, LESSON.l3, LEVEL.m1, at(2), { completed: true }),
      lessonRow(S.finished, LESSON.l4, LEVEL.m2, at(1), { completed: true }),
      lessonRow(S.mixed, LESSON.l1, LEVEL.m1, at(19, 10), { completed: true }),
      lessonRow(S.mixed, LESSON.l2, LEVEL.m1, at(19, 10), { progress: 50 }),
      lessonRow(S.mixed, LESSON.off, LEVEL.m2, at(19, 10), { completed: true }),
      lessonRow(S.mixed, LESSON.counting, LEVEL.numbers, at(19, 10), { completed: true }),
      // "Class 10"
      lessonRow(S.morning, LESSON.l1, LEVEL.m1, at(14), { completed: true }),
      lessonRow(S.onthemark, LESSON.l1, LEVEL.m1, SINCE, { completed: true }),
      lessonRow(S.undated, LESSON.l1, LEVEL.m1, at(1), { progress: 10, lastupdated: null }),
    ],
    studentlevelsprogress: [
      { studentlevelprogressid: nextId(), studentid: S.signedin, levelid: LEVEL.m1, gradeid: GRADE.beginner, curid: CURRICULUM.english, completed: true },
      { studentlevelprogressid: nextId(), studentid: S.repeat, levelid: LEVEL.m2, gradeid: GRADE.beginner, curid: CURRICULUM.english, completed: false },
    ],
    studentpoints: [
      pointsRow(S.repeat, LESSON.l1, LEVEL.m1, at(5), 90), // at or above the pass mark 80: finished before
      pointsRow(S.repeat, LESSON.l2, LEVEL.m1, at(5), 50), // below the pass mark 80: not finished before
      pointsRow(S.mixed, LESSON.l1, LEVEL.m1, at(5), 80),
      pointsRow(S.busy, LESSON.l1, LEVEL.m1, at(15), 100), // of the window itself
      pointsRow(S.morning, LESSON.l1, LEVEL.m1, at(13, 9), 90), // the day the window starts, an hour before it does
    ],
    studentawards: [
      awardRow(S.busy, LEVEL.m1, at(16)),
      awardRow(S.finished, LEVEL.m1, at(1)),
      awardRow(S.finished, LEVEL.deleted, at(14)),
      awardRow(S.finished, LEVEL.m2, at(19), true),
      awardRow(S.teacheraccount, LEVEL.m1, at(19)),
      awardRow(S.onthemark, LEVEL.m1, SINCE),
    ],
    studentcertificates: [
      certificateRow(S.busy, "level", LEVEL.m1, at(17), "Module one as issued"),
      certificateRow(S.finished, "level", LEVEL.deleted, at(15), "Old module as issued"),
      certificateRow(S.finished, "grade", GRADE.beginner, at(1), "Beginner as issued"),
      certificateRow(S.finished, "curriculum", CURRICULUM.english, at(18), "English as issued", at(19)),
      certificateRow(S.finished, "curriculum", CURRICULUM.off, at(3), undefined),
      certificateRow(S.teacheraccount, "level", LEVEL.m1, at(19), "Module one as issued"),
      certificateRow(S.onthemark, "level", LEVEL.m1, SINCE, "Module one as issued"),
    ],
    contenttranslations: [
      translation("curriculums", CURRICULUM.english, "curriculumname", "English", "ភាសាអង់គ្លេស"),
      translation("grades", GRADE.beginner, "gradename", "Beginner", "ថ្នាក់ដំបូង"),
      translation("levels", LEVEL.m1, "levelname", "Module one", "ម៉ូឌុលទី ១"),
      translation("lessons", LESSON.l1, "lessonname", "Greetings", "ការស្វាគមន៍"),
      translation("lessonquizzes", QUIZ.q1, "lessonquizname", "Greetings quiz", "សំណួរស្វាគមន៍"),
      translation("questions", QUESTION.a1, "questiontext", QUESTION_TEXT.a1[0], "ពាក្យណាជាការស្វាគមន៍?"),
      translation("questions", QUESTION.a1, "headingtext", QUESTION_TEXT.a1[1], "ការស្វាគមន៍"),
      translation("questions", QUESTION.a1, "questionoptiontext", "zz-option", "zz-option-km", uid(900)),
      translation("questions", QUESTION.m2, "questiontext", QUESTION_TEXT.m2[0], "សំណួរទី ២"),
    ],
  };
};
