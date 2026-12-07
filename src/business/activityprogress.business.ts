import { Op } from "sequelize";
import { lessons } from "src/models/data-models/lessons";
import { lessonlearnings } from "src/models/data-models/lessonlearnings";
import { lessonpractices } from "src/models/data-models/lessonpractices";
import { lessonpracticequestions } from "src/models/data-models/lessonpracticequestions";
import { lessonquizquestions } from "src/models/data-models/lessonquizquestions";
import { lessonquizzes } from "src/models/data-models/lessonquizzes";
import { levelquizquestions } from "src/models/data-models/levelquizquestions";
import { studentlearningprogress } from "src/models/data-models/studentlearningprogress";
import { studentprogress } from "src/models/data-models/studentprogress";
import { Progress } from "src/models/enums/progress.enum";
import { COMPLETED_PERCENTAGE } from "src/models/enums/constant.enum";
import { Token } from "src/models/token.model";
import { LessonBusiness } from "./lesson.business";

export type ActivityStatus = "done" | "inProgress" | "todo";

interface LearningActivityProgress {
  lessonlearningid: string;
  status: ActivityStatus;
  progress_percentage: number;
}

interface AttemptActivityProgress {
  status: ActivityStatus;
  attempts: number;
  best_percentage: number | null;
  question_count: number;
}

type PracticeActivityProgress = AttemptActivityProgress & { lessonpracticeid: string };
type QuizActivityProgress = AttemptActivityProgress & { lessonquizid: string };

interface LessonActivitiesProgress {
  learnings: LearningActivityProgress[];
  practices: PracticeActivityProgress[];
  quizzes: QuizActivityProgress[];
}

export class ActivityProgressBusiness {
  /**
   * Per-activity status (learning/practice/quiz) for every active item in a
   * lesson, for the calling student. Mirrors the read pattern used by
   * LessonBusiness.getuserlessonprogress (batched queries, no per-item
   * loops) but keeps its own file so it doesn't collide with the open PR
   * touching lesson.business.ts / result.business.ts /
   * lesson.learning.controller.ts.
   */
  getlessonactivitiesprogress = async (lessonid: string, user: Token) => {
    // Throws BadRequestException("Student Not Found") the same way the rest
    // of the student-only lesson routes do when the token has no matching
    // student (e.g. the "server" sync user) — reusing LessonBusiness's
    // helper instead of inventing a new error shape.
    const student = await new LessonBusiness().getstudent(user);

    const bylesson = await this.getactivitiesprogressforlessons([lessonid], student.studentid);
    const activities = bylesson.get(lessonid) ?? { learnings: [], practices: [], quizzes: [] };

    return {
      lessonid,
      pass_percentage: COMPLETED_PERCENTAGE,
      learnings: activities.learnings,
      practices: activities.practices,
      quizzes: activities.quizzes,
    };
  };

  /**
   * Same per-item data as getlessonactivitiesprogress, batched over every
   * active, non-deleted lesson in a level instead of a single lesson id —
   * one call for the whole Level Detail screen instead of one round trip
   * per lesson. Mirrors the lesson filter getlessonsbylevelid
   * (lesson.business.ts) uses: levelid + lessonstatus true + isdeleted
   * false. getlessonsbylevelid itself has no ORDER BY, so the lessonorder
   * ASC ordering here is ours to keep — it is not inherited from there.
   */
  getlevelactivitiesprogress = async (levelid: string, user: Token) => {
    const student = await new LessonBusiness().getstudent(user);

    const levellessons = await lessons.findAll({
      where: { levelid, lessonstatus: true, isdeleted: false },
      order: [["lessonorder", "ASC"]],
      attributes: ["lessonid", "lessonorder"],
    });

    const lessonids = levellessons.map((lesson) => lesson.lessonid);
    const [bylesson, levelquiz] = await Promise.all([
      this.getactivitiesprogressforlessons(lessonids, student.studentid),
      this.buildlevelquizprogress(levelid, student.studentid),
    ]);

    return {
      levelid,
      pass_percentage: COMPLETED_PERCENTAGE,
      levelquiz,
      lessons: levellessons.map((lesson) => {
        const activities = bylesson.get(lesson.lessonid) ?? {
          learnings: [],
          practices: [],
          quizzes: [],
        };
        return {
          lessonid: lesson.lessonid,
          lessonorder: lesson.lessonorder,
          learnings: activities.learnings,
          practices: activities.practices,
          quizzes: activities.quizzes,
        };
      }),
    };
  };

  /**
   * The shared batched core both entry points above call: one set of
   * queries (Op.in over ALL the given lesson ids) rather than looping per
   * lesson, then grouped back out by lessonid. Passing a single-element
   * array from getlessonactivitiesprogress makes that endpoint's output a
   * special case of this one, so refactoring never changes its shape.
   */
  private getactivitiesprogressforlessons = async (
    lessonids: string[],
    studentid: string
  ): Promise<Map<string, LessonActivitiesProgress>> => {
    const bylesson = new Map<string, LessonActivitiesProgress>();
    for (const lessonid of lessonids) {
      bylesson.set(lessonid, { learnings: [], practices: [], quizzes: [] });
    }
    if (lessonids.length === 0) return bylesson;

    const [learnings, practices, quizzes] = await Promise.all([
      lessonlearnings.findAll({
        where: { lessonid: { [Op.in]: lessonids }, lessonlearningstatus: true },
        order: [["lessonlearningorder", "ASC"]],
        attributes: ["lessonlearningid", "lessonid"],
      }),
      lessonpractices.findAll({
        where: { lessonid: { [Op.in]: lessonids }, lessonpracticestatus: true },
        order: [["lessonpracticeorder", "ASC"]],
        attributes: ["lessonpracticeid", "lessonid"],
      }),
      lessonquizzes.findAll({
        where: { lessonid: { [Op.in]: lessonids }, lessonquizstatus: true },
        order: [["lessonquizorder", "ASC"]],
        attributes: ["lessonquizid", "lessonid"],
      }),
    ]);

    const [learningsResult, practicesResult, quizzesResult] = await Promise.all([
      this.buildlearningsprogress(learnings, studentid),
      this.buildpracticesprogress(practices, studentid),
      this.buildquizzesprogress(quizzes, studentid),
    ]);

    // buildXprogress preserves the input array's order and length 1:1, so
    // zipping the source items (which carry lessonid) back against the
    // results by index is safe and keeps each lesson's own item order.
    learnings.forEach((learning, i) => {
      bylesson.get(learning.lessonid)?.learnings.push(learningsResult[i]);
    });
    practices.forEach((practice, i) => {
      bylesson.get(practice.lessonid)?.practices.push(practicesResult[i]);
    });
    quizzes.forEach((quiz, i) => {
      bylesson.get(quiz.lessonid)?.quizzes.push(quizzesResult[i]);
    });

    return bylesson;
  };

  private buildlearningsprogress = async (
    learnings: lessonlearnings[],
    studentid: string
  ): Promise<LearningActivityProgress[]> => {
    const lessonlearningids = learnings.map((l) => l.lessonlearningid);
    if (lessonlearningids.length === 0) return [];

    const rows = await studentlearningprogress.findAll({
      where: {
        studentid,
        lessonlearningid: { [Op.in]: lessonlearningids },
      },
      attributes: ["lessonlearningid", "viewed", "progress_percentage"],
    });
    const byid = new Map(rows.map((r) => [r.lessonlearningid, r]));

    return learnings.map((learning) => {
      const row = byid.get(learning.lessonlearningid);
      if (!row) {
        return {
          lessonlearningid: learning.lessonlearningid,
          status: "todo" as ActivityStatus,
          progress_percentage: 0,
        };
      }
      const done = (row.viewed ?? 0) > 0;
      const started = done || (row.progress_percentage ?? 0) > 0;
      const status: ActivityStatus = done ? "done" : started ? "inProgress" : "todo";
      const progress_percentage = done
        ? 100
        : Math.min(100, Math.max(0, row.progress_percentage ?? 0));
      return {
        lessonlearningid: learning.lessonlearningid,
        status,
        progress_percentage,
      };
    });
  };

  private buildquizzesprogress = async (
    quizzes: lessonquizzes[],
    studentid: string
  ): Promise<QuizActivityProgress[]> => {
    const lessonquizids = quizzes.map((q) => q.lessonquizid);
    if (lessonquizids.length === 0) return [];

    const [attempts, questions] = await Promise.all([
      studentprogress.findAll({
        where: {
          studentid,
          progresstype: Progress.LESSONQUIZ,
          studentprogressreferenceid: { [Op.in]: lessonquizids },
        },
        attributes: ["studentprogressreferenceid", "resultpercentage"],
      }),
      lessonquizquestions.findAll({
        where: {
          lessonquizid: { [Op.in]: lessonquizids },
          lessonquizquestionstatus: true,
        },
        attributes: ["lessonquizid"],
      }),
    ]);

    const byquiz = new Map<string, number[]>();
    for (const attempt of attempts) {
      const list = byquiz.get(attempt.studentprogressreferenceid) ?? [];
      list.push(Number(attempt.resultpercentage));
      byquiz.set(attempt.studentprogressreferenceid, list);
    }
    const questioncountbyquiz = new Map<string, number>();
    for (const question of questions) {
      questioncountbyquiz.set(
        question.lessonquizid,
        (questioncountbyquiz.get(question.lessonquizid) ?? 0) + 1
      );
    }

    return quizzes.map((quiz) => {
      const results = byquiz.get(quiz.lessonquizid) ?? [];
      const attemptcount = results.length;
      const best_percentage =
        attemptcount === 0 ? null : Number(Math.max(...results).toFixed(2));
      const status: ActivityStatus =
        best_percentage !== null && best_percentage >= COMPLETED_PERCENTAGE
          ? "done"
          : attemptcount > 0
          ? "inProgress"
          : "todo";
      return {
        lessonquizid: quiz.lessonquizid,
        status,
        attempts: attemptcount,
        best_percentage,
        question_count: questioncountbyquiz.get(quiz.lessonquizid) ?? 0,
      };
    });
  };

  /**
   * The module (level) quiz's status for one student: null when the level has
   * no switched-on module quiz question, otherwise the same shape and the
   * same status rule as a lesson quiz (best result at or above
   * COMPLETED_PERCENTAGE is done, any attempt below it is inProgress, none is
   * todo). Rows are the student's LEVELQUIZ results, which reference the
   * level id. Like the lesson quiz, the status does not look at `verified`.
   */
  private buildlevelquizprogress = async (
    levelid: string,
    studentid: string
  ): Promise<AttemptActivityProgress | null> => {
    const [attempts, questions] = await Promise.all([
      studentprogress.findAll({
        where: {
          studentid,
          progresstype: Progress.LEVELQUIZ,
          studentprogressreferenceid: levelid,
        },
        attributes: ["studentprogressreferenceid", "resultpercentage"],
      }),
      levelquizquestions.findAll({
        where: { levelid, levelquizquestionstatus: true },
        attributes: ["levelid"],
      }),
    ]);
    if (questions.length === 0) return null;

    const results = attempts.map((attempt) => Number(attempt.resultpercentage));
    const attemptcount = results.length;
    const best_percentage =
      attemptcount === 0 ? null : Number(Math.max(...results).toFixed(2));
    const status: ActivityStatus =
      best_percentage !== null && best_percentage >= COMPLETED_PERCENTAGE
        ? "done"
        : attemptcount > 0
        ? "inProgress"
        : "todo";
    return {
      status,
      attempts: attemptcount,
      best_percentage,
      question_count: questions.length,
    };
  };

  private buildpracticesprogress = async (
    practices: lessonpractices[],
    studentid: string
  ): Promise<PracticeActivityProgress[]> => {
    const lessonpracticeids = practices.map((p) => p.lessonpracticeid);
    if (lessonpracticeids.length === 0) return [];

    const [attempts, questions] = await Promise.all([
      studentprogress.findAll({
        where: {
          studentid,
          progresstype: Progress.LESSONPRACTICE,
          studentprogressreferenceid: { [Op.in]: lessonpracticeids },
        },
        attributes: ["studentprogressreferenceid", "marks"],
      }),
      lessonpracticequestions.findAll({
        where: {
          lessonpracticeid: { [Op.in]: lessonpracticeids },
          lessonpracticequestionstatus: true,
        },
        attributes: ["lessonpracticeid"],
      }),
    ]);

    const attemptsbypractice = new Map<string, number[]>();
    for (const attempt of attempts) {
      const list = attemptsbypractice.get(attempt.studentprogressreferenceid) ?? [];
      list.push(Number(attempt.marks));
      attemptsbypractice.set(attempt.studentprogressreferenceid, list);
    }
    const questioncountbypractice = new Map<string, number>();
    for (const question of questions) {
      questioncountbypractice.set(
        question.lessonpracticeid,
        (questioncountbypractice.get(question.lessonpracticeid) ?? 0) + 1
      );
    }

    return practices.map((practice) => {
      const marksperattempt = attemptsbypractice.get(practice.lessonpracticeid) ?? [];
      const attemptcount = marksperattempt.length;
      const activequestioncount = questioncountbypractice.get(practice.lessonpracticeid) ?? 0;

      // resultpercentage on studentprogress is not usable for practices: the
      // client only ever reports correct answers, so it always comes back
      // as 100 (or NaN when there are 0 questions). The real score is the
      // best attempt's marks (count of correct answers) against the
      // practice's current active question count, mirroring the filter
      // question.business.ts#getpracticequestions uses to serve questions.
      let best_percentage: number | null;
      let status: ActivityStatus;
      if (attemptcount === 0) {
        best_percentage = null;
        status = "todo";
      } else if (activequestioncount === 0) {
        // Nothing left to score against (all questions since deactivated) —
        // there's nothing to fail, so any attempt counts as done.
        best_percentage = null;
        status = "done";
      } else {
        const bestmarks = Math.max(...marksperattempt);
        const pct = Math.min(100, (bestmarks / activequestioncount) * 100);
        best_percentage = Number(pct.toFixed(2));
        status = best_percentage >= COMPLETED_PERCENTAGE ? "done" : "inProgress";
      }

      return {
        lessonpracticeid: practice.lessonpracticeid,
        status,
        attempts: attemptcount,
        best_percentage,
        question_count: activequestioncount,
      };
    });
  };
}
