import { startOfDay } from "date-fns";
import { col, fn, Op } from "sequelize";
import { RECENT_DAYS } from "src/constants/teacher-pages";
import { levels } from "src/models/data-models/levels";
import { grades } from "src/models/data-models/grades";
import { lessons } from "src/models/data-models/lessons";
import { lessonquizquestions } from "src/models/data-models/lessonquizquestions";
import { levelquizquestions } from "src/models/data-models/levelquizquestions";
import { questions } from "src/models/data-models/questions";
import { rpiuseraccess } from "src/models/data-models/rpiuseraccess";
import { studentactives } from "src/models/data-models/studentactives";
import { studentawards } from "src/models/data-models/studentawards";
import { studentcertificates } from "src/models/data-models/studentcertificates";
import { studentlessonsprogress } from "src/models/data-models/studentlessonsprogress";
import { studentlevelsprogress } from "src/models/data-models/studentlevelsprogress";
import { studentpoints } from "src/models/data-models/studentpoints";
import { studentprogress } from "src/models/data-models/studentprogress";
import { studentprogressquestions } from "src/models/data-models/studentprogressquestions";
import { UNRENDERED_TEMPLATE_TYPES } from "src/models/enums/constant.enum";
import { Progress } from "src/models/enums/progress.enum";
import { Token } from "src/models/token.model";
import { LessonRow, loadQuizContent } from "./certificate-eligibility";
import {
  firstPassedSince,
  hardestFirst,
  inactiveDays,
  isActive,
  isOn,
  lastActive,
  latestPer,
  latestTry,
  lower,
  QuestionCount,
  quizKey,
  quizResult,
  QuizResult,
  recentSince,
  standingOf,
  stuckOn,
  TryRow,
  triesByLearner,
} from "./class-numbers";
import { classesOfSchool, ClassName, classOfSchool, learnerOfSchool, learnersOfClasses, RosterLearner } from "./class-roster";
import { callerOf, curriculaInScope, curriculumIdsInScope, liveCurriculaByIds, notFound } from "./content-access";
import type { ContentTranslations, TranslatableTable } from "./content-translations";
import { snapshotOf, translationsFor } from "./learner-certificates";
import { lessonPassMark } from "./progress-rules";
import { NO_SCHOOL_NAME, SchoolScope, schoolScopeFromToken } from "./school-identity";
import { countLearnerProgress, doneLessonIdsOf, loadProgressContent, ProgressContent, StudentProgressSummary } from "./student.business";

/**
 * The teacher pages: how a class is doing, one learner's progress and which quizzes are hard. Read-only.
 *
 * Every number is the number the learner sees on their own pages: what a learner takes, the lessons and modules that
 * are done and a quiz's tries, best and pass come from the same functions as those pages. About a person an answer
 * holds a first name and a username, nothing else, and about a question nothing that says which answer is right.
 * The number of queries of each answer does not grow with the number of learners, lessons or tries.
 */

type Translations = Record<string, Record<string, string>>;
/** Only when the request asks for translations. */
export interface Translated {
  translations?: Translations;
}
export interface LevelName extends Translated { levelid: string; levelname: string; levelorder: number }
export interface GradeName extends Translated { gradeid: string; gradename: string }
export interface CurriculumName extends Translated { curriculumid: string; curriculumname: string }
export interface LessonName extends Translated { lessonid: string; lessonname: string; lessonorder: number }
export interface Person { studentid: string; firstname: string; username: string }

export type Reason =
  | { reason: "stuck"; level: LevelName; lesson: LessonName | null; tries: number; best: number }
  | { reason: "inactive"; days: number }
  | { reason: "not_started" };

/** A learner's level award or certificate, named. */
export interface AwardEntry {
  earnedat: string;
  level: { levelid: string; levelname: string | null; levelorder: number | null } & Translated;
}
export interface CertificateEntry extends Translated {
  issuedat: string;
  scope: "level" | "grade" | "curriculum";
  scopeid: string;
  name: string;
}

export interface Result {
  studentid: string;
  tries: number;
  best: number;
  passed: boolean;
  lasttry: string;
}

// ---- names and their translations --------------------------------------------------------------------------

/** The name objects of one answer, so that the translations of each table are read once for all of them. */
class Names {
  private readonly tables = new Map<TranslatableTable, { pk: string; field: string; entries: Array<{ id: string; name: string | null; target: Translated }> }>();

  /** Notes a row of the answer that carries the name of a content row, to be given its translations. */
  track<T extends object>(table: TranslatableTable, pk: string, field: string, id: string, name: string | null, target: T): T & Translated {
    const entry = this.tables.get(table) ?? { pk, field, entries: [] };
    entry.entries.push({ id, name, target: target as Translated });
    this.tables.set(table, entry);
    return target;
  }

  curriculum(row: { curriculumid: string; curriculumname: string }): CurriculumName {
    return this.track("curriculums", "curriculumid", "curriculumname", row.curriculumid, row.curriculumname, { curriculumid: row.curriculumid, curriculumname: row.curriculumname });
  }
  grade(row: { gradeid: string; gradename: string }): GradeName {
    return this.track("grades", "gradeid", "gradename", row.gradeid, row.gradename, { gradeid: row.gradeid, gradename: row.gradename });
  }
  level<E extends object>(row: { levelid: string; levelname: string; levelorder: number }, more?: E): LevelName & E {
    const entry = { levelid: row.levelid, levelname: row.levelname, levelorder: row.levelorder, ...(more as E) };
    return this.track("levels", "levelid", "levelname", row.levelid, row.levelname, entry);
  }
  lesson(row: LessonRow): LessonName {
    return this.track("lessons", "lessonid", "lessonname", row.lessonid, row.lessonname, { lessonid: row.lessonid, lessonname: row.lessonname, lessonorder: row.lessonorder });
  }

  async translate(translations: ContentTranslations | undefined): Promise<void> {
    if (!translations) return;
    for (const [table, { pk, field, entries }] of this.tables) {
      const found = await translationsFor(translations, table, pk, field, entries);
      entries.forEach((entry, at) => (entry.target.translations = found[at]));
    }
  }
}

// ---- content ------------------------------------------------------------------------------------------------

interface Curriculum { curriculumid: string; curriculumname: string }

interface Quiz {
  /** The id its tries carry: the lesson quiz's, or for a module quiz the level's. */
  id: string;
  key: string;
  level: { levelid: string; levelname: string; levelorder: number };
  /** Null on a module quiz. */
  lesson: LessonRow | null;
  /** The lesson quiz itself; null on a module quiz. */
  lessonquiz: { lessonquizid: string; lessonquizname: string | null } | null;
}

interface Module {
  curriculum: Curriculum;
  grade: { gradeid: string; gradename: string };
  level: { levelid: string; levelname: string; levelorder: number };
  /** Its lessons, in order. */
  lessons: LessonRow[];
  /** Its quizzes that exist (one with no question a learner can be shown does not), in teaching order. */
  quizzes: Quiz[];
}

interface Content {
  progress: ProgressContent;
  /** In teaching order. */
  modules: Module[];
}

type QuizContent = Awaited<ReturnType<typeof loadQuizContent>>;

const byOrder = (a: number, b: number, ida: string, idb: string): number => Number(a) - Number(b) || (ida < idb ? -1 : ida > idb ? 1 : 0);

const lessonsOfLevel = (content: QuizContent, levelid: string): LessonRow[] =>
  content.lessonRows.filter((l) => lower(l.levelid) === lower(levelid)).sort((a, b) => byOrder(a.lessonorder, b.lessonorder, a.lessonid, b.lessonid));

/** The lesson quizzes of a lesson that exist, in order. */
const quizzesOfLesson = (content: QuizContent, lessonid: string) =>
  content.quizRows
    .filter((q) => lower(q.lessonid) === lower(lessonid) && content.activeLessonQuizIds.has(lower(q.lessonquizid)))
    .sort((a, b) => byOrder(a.lessonquizorder, b.lessonquizorder, a.lessonquizid, b.lessonquizid));

/** The grades, levels, lessons and quizzes of the curricula, as the learners' own pages count them. */
async function loadContent(curricula: Curriculum[]): Promise<Content> {
  if (curricula.length === 0) {
    return { progress: { activeGrades: [], activeLevels: [], activeLessons: [] }, modules: [] };
  }
  const progress = await loadProgressContent(curricula);
  const quiz = await loadQuizContent(progress.activeLevels.map((l) => l.levelid));
  const modules: Module[] = [];
  for (const curriculum of curricula) {
    for (const grade of progress.activeGrades.filter((g) => g.curriculumid === curriculum.curriculumid)) {
      for (const level of progress.activeLevels.filter((l) => l.gradeid === grade.gradeid)) {
        const named = { levelid: level.levelid, levelname: level.levelname, levelorder: level.levelorder };
        const ofLevel = lessonsOfLevel(quiz, level.levelid);
        const quizzes: Quiz[] = ofLevel.flatMap((lesson) =>
          quizzesOfLesson(quiz, lesson.lessonid).map((q) => ({
            id: q.lessonquizid,
            key: quizKey(Progress.LESSONQUIZ, q.lessonquizid),
            level: named,
            lesson,
            lessonquiz: { lessonquizid: q.lessonquizid, lessonquizname: q.lessonquizname },
          })),
        );
        if (quiz.levelsWithQuiz.has(lower(level.levelid))) {
          quizzes.push({ id: level.levelid, key: quizKey(Progress.LEVELQUIZ, level.levelid), level: named, lesson: null, lessonquiz: null });
        }
        modules.push({ curriculum, grade: { gradeid: grade.gradeid, gradename: grade.gradename }, level: named, lessons: ofLevel, quizzes });
      }
    }
  }
  return { progress, modules };
}

// ---- reads of the learners' rows ------------------------------------------------------------------------------

/** Every try of the learners at the lesson quizzes and module quizzes named. */
async function readTries(studentids: string[], quizids: string[]): Promise<TryRow[]> {
  if (studentids.length === 0 || quizids.length === 0) return [];
  return (await studentprogress.findAll({
    where: {
      studentid: { [Op.in]: studentids },
      progresstype: { [Op.in]: [Progress.LESSONQUIZ, Progress.LEVELQUIZ] },
      studentprogressreferenceid: { [Op.in]: quizids },
    },
    attributes: ["studentprogressid", "studentid", "progresstype", "studentprogressreferenceid", "resultpercentage", "starttime"],
  })) as unknown as TryRow[];
}

/** The latest value of a date column per learner (or login): one grouped read. */
async function readLatest(
  model: { findAll: (options: object) => Promise<unknown> },
  idcolumn: string,
  column: string,
  ids: string[],
): Promise<Map<string, Date>> {
  if (ids.length === 0) return new Map();
  const rows = (await model.findAll({
    where: { [idcolumn]: { [Op.in]: ids } },
    attributes: [idcolumn, [fn("MAX", col(column)), column]],
    group: [idcolumn],
    raw: true,
  })) as Array<Record<string, unknown>>;
  return latestPer(rows, idcolumn, column);
}

const byLearner = <T extends { studentid: string }>(rows: T[]): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(lower(row.studentid)) ?? [];
    list.push(row);
    out.set(lower(row.studentid), list);
  }
  return out;
};

interface AwardRow { studentawardid: string; studentid: string; levelid: string; earnedat: Date; earnedat_approximate: boolean }
interface LessonProgressRow { studentid: string; lessonid: string; completed: boolean | null; progress: number | null; lastupdated: Date | null }

/** Everything the pages say about one learner. */
interface Facts {
  learner: RosterLearner;
  /** What the learner takes. */
  curricula: Curriculum[];
  /** The modules of what they take, in teaching order. */
  modules: Module[];
  summary: StudentProgressSummary;
  lessonRows: LessonProgressRow[];
  tries: Map<string, TryRow[]>;
  awards: AwardRow[];
  lastactive: Date | null;
  /** There is an activity, a try or a lesson progress row (a sign-in alone is not a start). */
  started: boolean;
}

async function organisationCurricula(user: Token, learners: RosterLearner[]): Promise<Curriculum[]> {
  const organisationid = callerOf(user)?.organisationid;
  if (!organisationid) return [];
  // one look at the union of the class's curricula: the organisation's own, then the live ones
  const owned = await curriculaInScope({ organisationid }, learners.flatMap((l) => l.curriculumids));
  if (owned.length === 0) return [];
  return (await liveCurriculaByIds(owned)).map((c) => ({ curriculumid: c.curriculumid, curriculumname: c.curriculumname }));
}

/** The facts of many learners, with every read made once for all of them. */
async function factsOf(user: Token, learners: RosterLearner[], now: Date): Promise<{ content: Content; facts: Facts[] }> {
  const curricula = await organisationCurricula(user, learners);
  const content = await loadContent(curricula);
  const ids = learners.map((l) => l.studentid);
  const lessonids = content.progress.activeLessons.map((l) => l.lessonid);
  const countedLevelids = [...new Set(content.progress.activeLessons.map((l) => l.levelid))];
  const quizids = content.modules.flatMap((m) => m.quizzes.map((q) => q.id));
  const some = ids.length > 0;

  const lessonProgress = some && lessonids.length
    ? ((await studentlessonsprogress.findAll({
        where: { studentid: ids, lessonid: lessonids },
        attributes: ["studentid", "lessonid", "completed", "progress", "lastupdated"],
      })) as unknown as LessonProgressRow[])
    : [];
  const levelFlags = some && countedLevelids.length
    ? await studentlevelsprogress.findAll({ where: { studentid: ids, levelid: countedLevelids }, attributes: ["studentid", "levelid", "completed"] })
    : [];
  // every award of the learners: a level counts as completed with one, and the recent ones are listed
  const awards = some
    ? ((await studentawards.findAll({
        where: { studentid: ids },
        attributes: ["studentawardid", "studentid", "levelid", "earnedat", "earnedat_approximate"],
      })) as unknown as AwardRow[])
    : [];
  const tries = triesByLearner(await readTries(ids, quizids));
  const signedIn = await readLatest(rpiuseraccess, "userid", "logintime", learners.map((l) => l.schooluserid));
  const activity = await readLatest(studentactives, "studentid", "created_at", ids);
  const lastTry = await readLatest(studentprogress, "studentid", "starttime", ids);
  // the rows of this grouped read say who has lesson progress at all, its values when it was last changed
  const lessonChanged = some
    ? ((await studentlessonsprogress.findAll({
        where: { studentid: { [Op.in]: ids } },
        attributes: ["studentid", [fn("MAX", col("lastupdated")), "lastupdated"]],
        group: ["studentid"],
        raw: true,
      })) as unknown as Array<{ studentid: string; lastupdated: Date | null }>)
    : [];
  const changed = latestPer(lessonChanged, "studentid", "lastupdated");
  const withProgress = new Set(lessonChanged.map((r) => lower(r.studentid)));

  const lessonRowsOf = byLearner(lessonProgress);
  const flagsOf = byLearner(levelFlags);
  const awardsOfLearner = byLearner(awards);

  const facts = learners.map((learner): Facts => {
    const id = lower(learner.studentid);
    const taken = new Set(learner.curriculumids.map(lower));
    const own = curricula.filter((c) => taken.has(lower(c.curriculumid)));
    const lessonRows = lessonRowsOf.get(id) ?? [];
    const awardRows = awardsOfLearner.get(id) ?? [];
    return {
      learner,
      curricula: own,
      modules: content.modules.filter((m) => own.includes(m.curriculum)),
      summary: countLearnerProgress(own, content.progress, { lessonProgress: lessonRows, levelFlags: flagsOf.get(id) ?? [], awards: awardRows }),
      lessonRows,
      tries: tries.get(id) ?? new Map(),
      awards: awardRows,
      lastactive: lastActive(signedIn.get(lower(learner.schooluserid)), activity.get(id), lastTry.get(id), changed.get(id), now),
      started: activity.has(id) || lastTry.has(id) || withProgress.has(id),
    };
  });
  return { content, facts };
}

/** The quizzes of the modules the learner takes that they have tried, in teaching order. */
const triedQuizzes = (facts: Facts, now: Date): Array<{ quiz: Quiz; result: QuizResult }> =>
  facts.modules.flatMap((m) =>
    m.quizzes.flatMap((quiz) => {
      const result = quizResult(facts.tries.get(quiz.key), now);
      return result ? [{ quiz, result }] : [];
    }),
  );

/** Why the learner needs a look: all the reasons that apply, stuck first. */
function reasonsOf(facts: Facts, names: Names, now: Date): Reason[] {
  const reasons: Reason[] = [];
  const stuck = stuckOn(triedQuizzes(facts, now));
  if (stuck) {
    reasons.push({
      reason: "stuck",
      level: names.level(stuck.quiz.level),
      lesson: stuck.quiz.lesson ? names.lesson(stuck.quiz.lesson) : null,
      tries: stuck.result.tries,
      best: stuck.result.best,
    });
  }
  const { lessonsCompleted, lessonsTotal } = facts.summary.totals;
  const days = inactiveDays({ started: facts.started, lessonsCompleted, lessonsTotal, lastactive: facts.lastactive, now });
  if (days !== null) reasons.push({ reason: "inactive", days });
  if (lessonsTotal > 0 && !facts.started) reasons.push({ reason: "not_started" });
  return reasons;
}

/** Lessons finished since `since`: done now, changed since, and not already finished on an earlier day. */
async function lessonsFinishedSince(facts: Facts[], since: Date): Promise<number> {
  const recent: Array<{ studentid: string; lessonid: string }> = [];
  for (const one of facts) {
    const done = doneLessonIdsOf(one.lessonRows);
    const changed = latestPer(one.lessonRows, "lessonid", "lastupdated");
    for (const lesson of one.modules.flatMap((m) => m.lessons)) {
      const at = changed.get(lower(lesson.lessonid));
      if (done.has(lesson.lessonid) && at && at.getTime() >= since.getTime()) recent.push({ studentid: one.learner.studentid, lessonid: lesson.lessonid });
    }
  }
  if (recent.length === 0) return 0;
  const lessonids = [...new Set(recent.map((r) => r.lessonid))];
  const marks = await lessons.findAll({ where: { lessonid: { [Op.in]: lessonids } }, attributes: ["lessonid", "passing_points", "total_points"] });
  const markOf = new Map(marks.map((l) => [lower(l.lessonid), lessonPassMark(l)]));
  // a row per learner, lesson and day, as the writer of studentpoints keeps them
  const earlier = await studentpoints.findAll({
    where: { studentid: { [Op.in]: [...new Set(recent.map((r) => r.studentid))] }, lessonid: { [Op.in]: lessonids }, created_at: { [Op.lt]: startOfDay(since) } },
    attributes: ["studentid", "lessonid", "lessonpoints"],
  });
  const before = new Set(
    earlier
      .filter((row) => Number(row.lessonpoints) >= (markOf.get(lower(row.lessonid)) ?? Number.POSITIVE_INFINITY))
      .map((row) => `${lower(row.studentid)}|${lower(row.lessonid)}`),
  );
  return recent.filter((r) => !before.has(`${lower(r.studentid)}|${lower(r.lessonid)}`)).length;
}

const newestFirst = <T>(rows: T[], at: (row: T) => Date, id: (row: T) => string): T[] =>
  [...rows].sort((a, b) => new Date(at(b)).getTime() - new Date(at(a)).getTime() || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0));

/** Each award with its level's name, whether or not the level is still live. */
async function namedAwards(rows: AwardRow[], names: Names): Promise<AwardEntry[]> {
  if (rows.length === 0) return [];
  const found = await levels.findAll({
    where: { levelid: { [Op.in]: [...new Set(rows.map((r) => r.levelid))] } },
    attributes: ["levelid", "levelname", "levelorder"],
  });
  const levelOf = new Map(found.map((l) => [lower(l.levelid), l]));
  return rows.map((row) => {
    const level = levelOf.get(lower(row.levelid));
    const levelname = level?.levelname ?? null;
    return {
      earnedat: new Date(row.earnedat).toISOString(),
      level: names.track("levels", "levelid", "levelname", row.levelid, levelname, { levelid: row.levelid, levelname, levelorder: level?.levelorder ?? null }),
    };
  });
}

interface CertificateRow { certificateid: string; studentid: string; scope: "level" | "grade" | "curriculum"; scopeid: string; issuedat: Date; snapshot: unknown }

/** The certificates of the learners that are still valid, newest first; `since` narrows them to the recent ones. */
async function readCertificates(studentids: string[], since?: Date): Promise<CertificateRow[]> {
  if (studentids.length === 0) return [];
  const rows = (await studentcertificates.findAll({
    where: { studentid: { [Op.in]: studentids }, revokedat: null, ...(since ? { issuedat: { [Op.gte]: since } } : {}) },
    attributes: ["certificateid", "studentid", "scope", "scopeid", "issuedat", "snapshot"],
    raw: true,
  })) as unknown as CertificateRow[];
  return newestFirst(rows, (r) => r.issuedat, (r) => r.certificateid);
}

/**
 * A certificate's name: the live level's, grade's or curriculum's when it is in what the learner takes, else the
 * name the certificate was issued with, else "".
 */
function certificateEntry(row: CertificateRow, facts: Facts, content: Content, names: Names): CertificateEntry {
  const is = (id: string) => lower(id) === lower(row.scopeid);
  const taken = new Set(facts.curricula.map((c) => lower(c.curriculumid)));
  const ownGrades = content.progress.activeGrades.filter((g) => taken.has(lower(g.curriculumid)));
  const live =
    row.scope === "curriculum"
      ? facts.curricula.find((c) => is(c.curriculumid))?.curriculumname
      : row.scope === "grade"
      ? ownGrades.find((g) => is(g.gradeid))?.gradename
      : content.progress.activeLevels.find((l) => is(l.levelid) && ownGrades.some((g) => g.gradeid === l.gradeid))?.levelname;
  const snapshot = snapshotOf(row).scopename;
  const name = live ?? (typeof snapshot === "string" ? snapshot : "");
  const table = row.scope === "curriculum" ? "curriculums" : row.scope === "grade" ? "grades" : "levels";
  const pk = row.scope === "curriculum" ? "curriculumid" : row.scope === "grade" ? "gradeid" : "levelid";
  const field = row.scope === "curriculum" ? "curriculumname" : row.scope === "grade" ? "gradename" : "levelname";
  return names.track(table, pk, field, row.scopeid, name, { issuedat: new Date(row.issuedat).toISOString(), scope: row.scope, scopeid: row.scopeid, name });
}

// ---- the quiz pages ---------------------------------------------------------------------------------------------

const person = (l: RosterLearner): Person => ({ studentid: l.studentid, firstname: l.firstname, username: l.username });

/** The live module of this level: the level, its grade and its curriculum all live, else the 404 of absent content. */
async function liveModule(levelid: string) {
  const level = await levels.findOne({ where: { levelid, levelstatus: true, isdeleted: false }, attributes: ["levelid", "gradeid", "levelname", "levelorder"] });
  if (!level) throw notFound();
  const grade = await grades.findOne({ where: { gradeid: level.gradeid, gradestatus: true, isdeleted: false }, attributes: ["gradeid", "curriculumid", "gradename"] });
  if (!grade) throw notFound();
  const [curriculum] = await liveCurriculaByIds([grade.curriculumid]);
  if (!curriculum) throw notFound();
  return { level, grade, curriculum };
}

/** The learners of the class who take the curriculum. */
async function takersOf(school: SchoolScope, klass: ClassName, curriculumid: string): Promise<RosterLearner[]> {
  const learners = await learnersOfClasses(school, [klass.standardid]);
  return learners.filter((l) => l.curriculumids.some((id) => lower(id) === lower(curriculumid)));
}

interface TakerQuiz {
  results: Result[];
  /** Each learner's latest try, for those who tried. */
  latest: TryRow[];
}

/** The class at one quiz: the results of the learners who tried it, in the learners' order. */
const quizOfTakers = (learners: RosterLearner[], tries: Map<string, Map<string, TryRow[]>>, key: string, now: Date): TakerQuiz => {
  const results: Result[] = [];
  const latest: TryRow[] = [];
  for (const learner of learners) {
    const own = tries.get(lower(learner.studentid))?.get(key);
    const result = quizResult(own, now);
    if (!result) continue;
    results.push({ studentid: learner.studentid, tries: result.tries, best: result.best, passed: result.passed, lasttry: result.lasttry.toISOString() });
    latest.push(latestTry(own as TryRow[]));
  }
  return { results, latest };
};

export interface QuestionStanding extends QuestionCount {
  question: { questionid: string; templatetypeid: number; questiontext: string; questionheading: { headingtext: string } } & Translated;
}

/** A row that puts a question in a quiz. */
interface Attached {
  quizid: string;
  attachid: string;
  questionid: string;
  order: number;
}

const headingText = (heading: unknown): string => {
  let value = heading;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return "";
    }
  }
  const text = (value as { headingtext?: unknown } | null | undefined)?.headingtext;
  return typeof text === "string" ? text : "";
};

/**
 * The questions of each quiz, hardest first. `number` is the place among the questions the app is served (switched
 * on, by the order column, then by the attaching row's id); the listed ones are those a learner can be shown. A
 * learner's latest try decides: tried when it has a row for the question, right when one of those rows is correct.
 */
async function questionStandings(attached: Attached[], latestOf: Map<string, TryRow[]>): Promise<Map<string, QuestionStanding[]>> {
  const questionids = [...new Set(attached.map((a) => a.questionid))];
  const rows = questionids.length
    ? await questions.findAll({ where: { questionid: { [Op.in]: questionids } }, attributes: ["questionid", "templatetypeid", "questiontext", "questionheading"] })
    : [];
  const questionOf = new Map(rows.map((q) => [lower(q.questionid), q]));
  const tryids = [...latestOf.values()].flat().map((t) => t.studentprogressid);
  const answers = tryids.length
    ? await studentprogressquestions.findAll({ where: { studentprogressid: { [Op.in]: tryids } }, attributes: ["studentprogressid", "referencequestionid", "iscorrect"] })
    : [];
  // for each try and attaching row: whether one of the rows is correct
  const answered = new Map<string, boolean>();
  for (const a of answers) {
    const key = `${lower(a.studentprogressid)}|${lower(a.referencequestionid)}`;
    answered.set(key, (answered.get(key) ?? false) || isOn(a.iscorrect));
  }

  const out = new Map<string, QuestionStanding[]>();
  for (const [quizid, latest] of latestOf) {
    const served = attached
      .filter((a) => lower(a.quizid) === quizid && questionOf.has(lower(a.questionid)))
      .sort((a, b) => byOrder(a.order, b.order, a.attachid, b.attachid));
    const list: QuestionStanding[] = [];
    served.forEach((a, at) => {
      const question = questionOf.get(lower(a.questionid)) as (typeof rows)[number];
      if (UNRENDERED_TEMPLATE_TYPES.includes(Number(question.templatetypeid))) return;
      const marks = latest.map((t) => answered.get(`${lower(t.studentprogressid)}|${lower(a.attachid)}`)).filter((m): m is boolean => m !== undefined);
      list.push({
        number: at + 1,
        tried: marks.length,
        right: marks.filter(Boolean).length,
        question: {
          questionid: question.questionid,
          templatetypeid: question.templatetypeid,
          questiontext: question.questiontext ?? "",
          questionheading: { headingtext: headingText(question.questionheading) },
        },
      });
    });
    out.set(quizid, list.sort(hardestFirst));
  }
  return out;
}

const schoolOf = async (user: Token): Promise<SchoolScope> => (await schoolScopeFromToken(user)) ?? NO_SCHOOL_NAME;

// ---- the six answers --------------------------------------------------------------------------------------------

export class TeacherPagesBusiness {
  /** The school's classes, each with the number of learners in it. */
  getclasses = async (user: Token, now: Date = new Date()) => {
    const school = await schoolOf(user);
    const classes = await classesOfSchool(school);
    const learners = await learnersOfClasses(school, classes.map((c) => c.standardid));
    const counts = new Map<string, number>();
    for (const l of learners) counts.set(lower(l.standard), (counts.get(lower(l.standard)) ?? 0) + 1);
    return { asof: now.toISOString(), classes: classes.map((c) => ({ ...c, learners: counts.get(lower(c.standardid)) ?? 0 })) };
  };

  /** One class: what happened lately, who needs a look, and the modules to pick from. */
  getclassoverview = async (user: Token, standardid: string, translations?: ContentTranslations, now: Date = new Date()) => {
    const school = await schoolOf(user);
    const klass = await classOfSchool(school, standardid);
    const learners = await learnersOfClasses(school, [klass.standardid]);
    const { content, facts } = await factsOf(user, learners, now);
    const inScope = new Set((await curriculumIdsInScope(user)).map(lower));
    const since = recentSince(now);
    const names = new Names();

    const listed = facts.map((one) => ({
      ...person(one.learner),
      lastactive: one.lastactive ? one.lastactive.toISOString() : null,
      lessonsCompleted: one.summary.totals.lessonsCompleted,
      lessonsTotal: one.summary.totals.lessonsTotal,
      reasons: reasonsOf(one, names, now),
    }));

    const modules = content.modules
      .filter((m) => m.lessons.length > 0 && inScope.has(lower(m.curriculum.curriculumid)))
      .map((m) =>
        names.level(m.level, {
          grade: names.grade(m.grade),
          curriculum: names.curriculum(m.curriculum),
          learners: facts.filter((one) => one.modules.includes(m)).length,
          current: facts.filter((one) => one.summary.curricula.some((c) => c.currentLevel?.levelid === m.level.levelid)).length,
        }),
      );

    const lessonsCompleted = await lessonsFinishedSince(facts, since);
    const quizzesPassed = facts.reduce(
      (sum, one) =>
        sum + one.modules.flatMap((m) => m.quizzes).filter((quiz) => firstPassedSince(one.tries.get(quiz.key) ?? [], since)).length,
      0,
    );

    const awardRows = newestFirst(
      facts.flatMap((one) => one.awards).filter((a) => !isOn(a.earnedat_approximate) && new Date(a.earnedat).getTime() >= since.getTime()),
      (a) => a.earnedat,
      (a) => a.studentawardid,
    );
    const newawards = (await namedAwards(awardRows, names)).map((award, at) => ({ studentid: awardRows[at].studentid, ...award }));
    const factsById = new Map(facts.map((one) => [lower(one.learner.studentid), one]));
    const newcertificates = (await readCertificates(learners.map((l) => l.studentid), since)).map((row) => {
      const entry = certificateEntry(row, factsById.get(lower(row.studentid)) as Facts, content, names);
      return Object.assign(entry, { studentid: row.studentid });
    });

    await names.translate(translations);
    return {
      asof: now.toISOString(),
      recent: { days: RECENT_DAYS, since: since.toISOString(), lessonsCompleted, quizzesPassed, awards: newawards.length, certificates: newcertificates.length },
      class: klass,
      totals: {
        learners: facts.length,
        active: facts.filter((one) => isActive(one.lastactive, now)).length,
        lessonsCompleted: facts.reduce((sum, one) => sum + one.summary.totals.lessonsCompleted, 0),
        lessonsTotal: facts.reduce((sum, one) => sum + one.summary.totals.lessonsTotal, 0),
      },
      learners: listed,
      modules,
      newawards,
      newcertificates,
    };
  };

  /** One learner of the school: their modules, the quizzes they tried, their awards and certificates. */
  getlearner = async (user: Token, studentid: string, translations?: ContentTranslations, now: Date = new Date()) => {
    const school = await schoolOf(user);
    const learner = await learnerOfSchool(school, studentid);
    // a class that is not one of the school's (or is deleted) is no class
    const klass = learner.standard ? (await classesOfSchool(school)).find((c) => lower(c.standardid) === lower(learner.standard)) ?? null : null;
    const { content, facts } = await factsOf(user, [learner], now);
    const one = facts[0];
    const names = new Names();

    const counted = new Map(one.summary.curricula.flatMap((c) => c.grades.flatMap((g) => g.levels)).map((l) => [l.levelid, l]));
    const modules = one.modules
      .filter((m) => m.lessons.length > 0)
      .map((m) => {
        const level = counted.get(m.level.levelid);
        return names.level(m.level, {
          grade: names.grade(m.grade),
          curriculum: names.curriculum(m.curriculum),
          lessonsCompleted: level?.lessonsCompleted ?? 0,
          lessonsTotal: level?.lessonsTotal ?? 0,
          completed: level?.completed ?? false,
        });
      });

    const quizzes = triedQuizzes(one, now)
      // newest try first; the sort is stable, so equal times keep the teaching order
      .sort((a, b) => b.result.lasttry.getTime() - a.result.lasttry.getTime())
      .map(({ quiz, result }) => ({
        level: names.level(quiz.level),
        lesson: quiz.lesson ? names.lesson(quiz.lesson) : null,
        lessonquiz: quiz.lessonquiz
          ? names.track("lessonquizzes", "lessonquizid", "lessonquizname", quiz.lessonquiz.lessonquizid, quiz.lessonquiz.lessonquizname, { ...quiz.lessonquiz })
          : null,
        tries: result.tries,
        best: result.best,
        passed: result.passed,
        lasttry: result.lasttry.toISOString(),
      }));

    const awardRows = newestFirst(one.awards, (a) => a.earnedat, (a) => a.studentawardid);
    const awards = (await namedAwards(awardRows, names)).map((award, at) => ({ ...award, approximate: isOn(awardRows[at].earnedat_approximate) }));
    const certificates = (await readCertificates([learner.studentid])).map((row) => certificateEntry(row, one, content, names));
    const reasons = reasonsOf(one, names, now);

    await names.translate(translations);
    return {
      asof: now.toISOString(),
      learner: { ...person(learner), class: klass, lastactive: one.lastactive ? one.lastactive.toISOString() : null },
      totals: { lessonsCompleted: one.summary.totals.lessonsCompleted, lessonsTotal: one.summary.totals.lessonsTotal },
      reasons,
      modules,
      quizzes,
      awards,
      certificates,
    };
  };

  /** One module for one class: every quiz of it, and who stands where. */
  getclassmodule = async (user: Token, standardid: string, levelid: string, translations?: ContentTranslations, now: Date = new Date()) => {
    const school = await schoolOf(user);
    const klass = await classOfSchool(school, standardid);
    const { level, grade, curriculum } = await liveModule(levelid);
    const learners = await takersOf(school, klass, curriculum.curriculumid);
    const content = await loadQuizContent([level.levelid]);
    const ofLevel = lessonsOfLevel(content, level.levelid);
    const hasLevelQuiz = content.levelsWithQuiz.has(lower(level.levelid));
    const quizids = [...ofLevel.flatMap((l) => quizzesOfLesson(content, l.lessonid).map((q) => q.lessonquizid)), ...(hasLevelQuiz ? [level.levelid] : [])];
    const tries = triesByLearner(await readTries(learners.map((l) => l.studentid), quizids));
    const names = new Names();
    const standing = (key: string) => {
      const { results } = quizOfTakers(learners, tries, key, now);
      return { ...standingOf(results), results };
    };

    const body = {
      asof: now.toISOString(),
      class: klass,
      level: names.level(level, { grade: names.grade(grade), curriculum: names.curriculum(curriculum) }),
      learners: learners.map(person),
      lessons: ofLevel.map((lesson) =>
        Object.assign(names.lesson(lesson), {
          quizzes: quizzesOfLesson(content, lesson.lessonid).map((q) =>
            names.track("lessonquizzes", "lessonquizid", "lessonquizname", q.lessonquizid, q.lessonquizname, {
              lessonquizid: q.lessonquizid,
              lessonquizname: q.lessonquizname,
              ...standing(quizKey(Progress.LESSONQUIZ, q.lessonquizid)),
            }),
          ),
        }),
      ),
      levelquiz: hasLevelQuiz ? standing(quizKey(Progress.LEVELQUIZ, level.levelid)) : null,
    };
    await names.translate(translations);
    return body;
  };

  /** The lesson quizzes of one lesson for one class, with their questions, hardest first. */
  getclasslesson = async (user: Token, standardid: string, lessonid: string, translations?: ContentTranslations, now: Date = new Date()) => {
    const school = await schoolOf(user);
    const klass = await classOfSchool(school, standardid);
    const lesson = await lessons.findOne({ where: { lessonid, lessonstatus: true, isdeleted: false }, attributes: ["lessonid", "levelid", "lessonname", "lessonorder"] });
    if (!lesson) throw notFound();
    const { level, curriculum } = await liveModule(lesson.levelid);
    const learners = await takersOf(school, klass, curriculum.curriculumid);
    const content = await loadQuizContent([level.levelid]);
    const quizRows = quizzesOfLesson(content, lesson.lessonid);
    const tries = triesByLearner(await readTries(learners.map((l) => l.studentid), quizRows.map((q) => q.lessonquizid)));
    const takers = new Map(quizRows.map((q) => [lower(q.lessonquizid), quizOfTakers(learners, tries, quizKey(Progress.LESSONQUIZ, q.lessonquizid), now)]));
    const attached: Attached[] = quizRows.length
      ? (
          await lessonquizquestions.findAll({
            where: { lessonquizid: { [Op.in]: quizRows.map((q) => q.lessonquizid) }, lessonquizquestionstatus: true },
            attributes: ["lessonquizquestionid", "lessonquizid", "questionid", "lessonquizquestionorder"],
          })
        ).map((a) => ({ quizid: a.lessonquizid, attachid: a.lessonquizquestionid, questionid: a.questionid, order: a.lessonquizquestionorder }))
      : [];
    const standings = await questionStandings(attached, new Map([...takers].map(([id, t]) => [id, t.latest])));
    const names = new Names();
    const body = {
      asof: now.toISOString(),
      class: klass,
      level: names.level(level),
      lesson: names.lesson(lesson) as LessonName | null,
      learners: learners.map(person),
      quizzes: quizRows.map((q) => {
        const { results } = takers.get(lower(q.lessonquizid)) as TakerQuiz;
        return names.track("lessonquizzes", "lessonquizid", "lessonquizname", q.lessonquizid, q.lessonquizname, {
          lessonquizid: q.lessonquizid as string | null,
          lessonquizname: q.lessonquizname as string | null,
          ...standingOf(results),
          results,
          questions: standings.get(lower(q.lessonquizid)) ?? [],
        });
      }),
    };
    await names.translate(translations);
    await translations?.decorate("questions", body.quizzes.flatMap((q) => q.questions.map((s) => s.question)));
    return body;
  };

  /** A module's own quiz for one class, with its questions, hardest first. 404 when the module has none. */
  getclassmodulequiz = async (user: Token, standardid: string, levelid: string, translations?: ContentTranslations, now: Date = new Date()) => {
    const school = await schoolOf(user);
    const klass = await classOfSchool(school, standardid);
    const { level, curriculum } = await liveModule(levelid);
    const content = await loadQuizContent([level.levelid]);
    if (!content.levelsWithQuiz.has(lower(level.levelid))) throw notFound();
    const learners = await takersOf(school, klass, curriculum.curriculumid);
    const tries = triesByLearner(await readTries(learners.map((l) => l.studentid), [level.levelid]));
    const { results, latest } = quizOfTakers(learners, tries, quizKey(Progress.LEVELQUIZ, level.levelid), now);
    const attached: Attached[] = (
      await levelquizquestions.findAll({
        where: { levelid: level.levelid, levelquizquestionstatus: true },
        attributes: ["levelquizquestionid", "levelid", "questionid", "levelquizquestionorder"],
      })
    ).map((a) => ({ quizid: a.levelid, attachid: a.levelquizquestionid, questionid: a.questionid, order: a.levelquizquestionorder }));
    const standings = await questionStandings(attached, new Map([[lower(level.levelid), latest]]));
    const names = new Names();
    const body = {
      asof: now.toISOString(),
      class: klass,
      level: names.level(level),
      lesson: null as LessonName | null,
      learners: learners.map(person),
      quizzes: [
        {
          lessonquizid: null as string | null,
          lessonquizname: null as string | null,
          ...standingOf(results),
          results,
          questions: standings.get(lower(level.levelid)) ?? [],
        },
      ],
    };
    await names.translate(translations);
    await translations?.decorate("questions", body.quizzes[0].questions.map((s) => s.question));
    return body;
  };
}
