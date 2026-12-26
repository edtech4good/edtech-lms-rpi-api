import { HARD_MIN_TRIED, HARD_NOT_PASSED_ONE_IN, RECENT_DAYS, STUCK_TRIES } from "src/constants/teacher-pages";
import { Progress } from "src/models/enums/progress.enum";
import { quizStanding } from "./quiz-standing";

/**
 * The numbers of the teacher pages, computed from rows that are already read: no database here. What a learner's own
 * pages count the same way is not repeated here: lessons and modules are counted by `countLearnerProgress`, a quiz's
 * tries, best and pass by `quizStanding`.
 */

const DAY = 24 * 60 * 60 * 1000;

export const lower = (value: unknown): string => String(value ?? "").toLowerCase();
export const isOn = (value: unknown): boolean => value === true || value === 1 || value === "1";

/** The start of the window of "lately": RECENT_DAYS times 24 hours before `now`. */
export const recentSince = (now: Date): Date => new Date(now.getTime() - RECENT_DAYS * DAY);

/** A device's clock can be ahead: no time of a learner's is later than now. */
export const notAfter = (date: Date, now: Date): Date => (date.getTime() > now.getTime() ? now : date);

/** The latest value of `column` per learner (or login), keyed by the lower-case id of `idcolumn`; rows without a value count for nothing. */
export const latestPer = <T extends object>(rows: T[], idcolumn: keyof T, column: keyof T): Map<string, Date> => {
  const latest = new Map<string, Date>();
  for (const row of rows) {
    const value = row[column] as unknown;
    if (value === null || value === undefined) continue;
    const date = new Date(value as string | number | Date);
    const key = lower(row[idcolumn]);
    const known = latest.get(key);
    if (!known || date.getTime() > known.getTime()) latest.set(key, date);
  }
  return latest;
};

/**
 * Last active: the latest of the last sign-in, the last activity and the last try; when there is none of them, the
 * latest change of a lesson's progress; else null. Never later than now.
 */
export const lastActive = (signedIn: Date | undefined, activity: Date | undefined, tried: Date | undefined, lessonProgress: Date | undefined, now: Date): Date | null => {
  const seen = [signedIn, activity, tried].filter((d): d is Date => d !== undefined);
  const last = seen.length ? new Date(Math.max(...seen.map((d) => d.getTime()))) : lessonProgress;
  return last ? notAfter(last, now) : null;
};

export const isActive = (lastactive: Date | null, now: Date): boolean => lastactive !== null && lastactive.getTime() > recentSince(now).getTime();

// ---- quizzes ------------------------------------------------------------------------------------------------

export interface TryRow {
  studentprogressid: string;
  studentid: string;
  progresstype: number;
  studentprogressreferenceid: string;
  resultpercentage: number | string | null;
  starttime: Date | string;
}

/** A lesson quiz's tries carry its id, a module quiz's the module's (level's) id. */
export const quizKey = (progresstype: Progress, referenceid: string): string => `${progresstype}|${lower(referenceid)}`;

/** The tries of many learners, by learner and then by quiz (`quizKey`). */
export const triesByLearner = (rows: TryRow[]): Map<string, Map<string, TryRow[]>> => {
  const out = new Map<string, Map<string, TryRow[]>>();
  for (const row of rows) {
    const quizzes = out.get(lower(row.studentid)) ?? new Map<string, TryRow[]>();
    out.set(lower(row.studentid), quizzes);
    const key = quizKey(Number(row.progresstype), row.studentprogressreferenceid);
    const list = quizzes.get(key) ?? [];
    list.push(row);
    quizzes.set(key, list);
  }
  return out;
};

export interface QuizResult {
  tries: number;
  best: number;
  passed: boolean;
  lasttry: Date;
}

const time = (row: TryRow): number => new Date(row.starttime).getTime();

/** One learner at one quiz, from every try of theirs at it; null with no try. */
export const quizResult = (tries: TryRow[] | undefined, now: Date): QuizResult | null => {
  if (!tries || tries.length === 0) return null;
  const standing = quizStanding(tries.map((row) => Number(row.resultpercentage)));
  return {
    tries: standing.attempts,
    best: standing.best_percentage as number,
    passed: standing.status === "done",
    lasttry: notAfter(new Date(Math.max(...tries.map(time))), now),
  };
};

/** Whether the first try that passed started at or after `since`. */
export const firstPassedSince = (tries: TryRow[], since: Date): boolean => {
  const passes = tries.filter((row) => quizStanding([Number(row.resultpercentage)]).status === "done").map(time);
  return passes.length > 0 && Math.min(...passes) >= since.getTime();
};

/** The latest try: the latest start, then the higher id. */
export const latestTry = (tries: TryRow[]): TryRow =>
  tries.reduce((latest, row) =>
    time(row) > time(latest) || (time(row) === time(latest) && lower(row.studentprogressid) > lower(latest.studentprogressid)) ? row : latest,
  );

export interface Standing {
  tried: number;
  passed: number;
  average: number | null;
  hard: boolean;
}

/** A class at one quiz, from the results of the learners who tried it. */
export const standingOf = (results: Array<{ best: number; passed: boolean }>): Standing => {
  const tried = results.length;
  const passed = results.filter((r) => r.passed).length;
  return {
    tried,
    passed,
    average: tried === 0 ? null : Number((results.reduce((sum, r) => sum + r.best, 0) / tried).toFixed(2)),
    hard: tried >= HARD_MIN_TRIED && (tried - passed) * HARD_NOT_PASSED_ONE_IN >= tried,
  };
};

// ---- why a learner needs a look -------------------------------------------------------------------------------

/** The quiz a learner is stuck on, among their results in teaching order: the most tries, then the lowest best, then the first. */
export const stuckOn = <T extends { result: QuizResult }>(quizzes: T[]): T | undefined =>
  quizzes
    .filter((q) => q.result.tries >= STUCK_TRIES && !q.result.passed)
    // the sort is stable, so equal tries and best keep the teaching order
    .sort((a, b) => b.result.tries - a.result.tries || a.result.best - b.result.best)[0];

/** The whole days without activity of a learner who has started and not finished, when that is RECENT_DAYS or more; else null. */
export const inactiveDays = (args: { started: boolean; lessonsCompleted: number; lessonsTotal: number; lastactive: Date | null; now: Date }): number | null => {
  const { started, lessonsCompleted, lessonsTotal, lastactive, now } = args;
  if (!started || lessonsCompleted >= lessonsTotal || lastactive === null || isActive(lastactive, now)) return null;
  return Math.floor((now.getTime() - lastactive.getTime()) / DAY);
};

// ---- questions --------------------------------------------------------------------------------------------------

/** A question's place among the served ones and how the learners' latest tries went. */
export interface QuestionCount {
  number: number;
  tried: number;
  right: number;
}

/**
 * Hardest first: the tried ones by the share that got them right (compared as whole numbers), then the more tried,
 * then by number; the untried ones last, by number.
 */
export const hardestFirst = (a: QuestionCount, b: QuestionCount): number => {
  if (a.tried === 0 || b.tried === 0) {
    return a.tried === b.tried ? a.number - b.number : b.tried - a.tried;
  }
  return a.right * b.tried - b.right * a.tried || b.tried - a.tried || a.number - b.number;
};
