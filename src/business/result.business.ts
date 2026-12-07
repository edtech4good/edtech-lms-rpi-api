/* eslint-disable @typescript-eslint/no-explicit-any */
import { forkJoin, from } from "rxjs";
import { curriculumbaseline, lessonpractices, lessonquizzes, levels, studentprogress, studentprogressAttributes, studentprogressquestions, } from "src/models/data-models/init-models";
import { Progress } from "src/models/enums/progress.enum";
import { Token } from "src/models/token.model";
import { randomUUID } from 'node:crypto';
import { LessonBusiness } from "./lesson.business";
import { Transaction, UniqueConstraintError } from "sequelize";
import { dbinstance } from "src/services/dbservice";
import { gradingMode, requireGradedAnswers } from "src/config";

/**
 * The one place that decides which past passes count.
 *
 * With GRADING_MODE=enforce and REQUIRE_GRADED_ANSWERS on, only a
 * server-verified pass (`verified = 1`) counts, so an earlier unverified
 * pass neither short-circuits a new attempt nor keeps a pass that the
 * setting says should not count. In every other combination the rule is
 * unchanged: any `ispass = 1` row counts.
 *
 * Applies to quizzes and level quizzes (the activities REQUIRE gates).
 * Practice is never gated, so its callers do not use this.
 */
export const countedpassclause = (): { verified?: true } =>
    gradingMode() === "enforce" && requireGradedAnswers() ? { verified: true } : {};

/**
 * The columns of a stored answer. Only these are written, from the submitted item: every other property the
 * client sent is ignored, and the row's own ids are the server's. (An absent value is left out so that the
 * column keeps its default.)
 */
const answerrow = (x: any, studentprogressid: string, referencequestionkey: string) => {
    const known: Record<string, unknown> = {
        tries: x.tries,
        iscorrect: x.iscorrect,
        answer: x.answer,
        clientiscorrect: x.clientiscorrect,
        servergrade: x.servergrade,
    };
    for (const key of Object.keys(known)) {
        if (known[key] === undefined) {
            delete known[key];
        }
    }
    return {
        ...known,
        studentprogressid,
        studentprogressquestionid: randomUUID(),
        referencequestionid: x[referencequestionkey],
    };
};

const insertquestion = async (
    studentprogressid: string,
    resultprogressquestions: any,
    referencequestionkey: string,
    transaction: Transaction
) => {
    await forkJoin(
        JSON.parse(resultprogressquestions).map((x: any) => from(
            studentprogressquestions.create(answerrow(x, studentprogressid, referencequestionkey) as any, {transaction})
        ))
    ).toPromise();
};
export class ResultBusiness {
    /**
     * True when the learner has a counting pass for this activity. `gated`
     * (default) applies the REQUIRE_GRADED_ANSWERS rule; practice passes
     * `false` because practice is never gated.
     */
    ispass = async (studentid: string, studentprogressreferenceid: string, gated = true) => {
        const count = await studentprogress.count({
            where: {
                studentid,
                studentprogressreferenceid,
                ispass: true,
                ...(gated ? countedpassclause() : {})
            }
        });
        return count > 0;
    }

    /** True when the learner has a pass of this activity that the server marked itself (`verified`). */
    hasverifiedpass = async (studentid: string, studentprogressreferenceid: string) => {
        const count = await studentprogress.count({
            where: { studentid, studentprogressreferenceid, ispass: true, verified: true }
        });
        return count > 0;
    }

    /**
     * Stores one more attempt at a quiz the learner already holds a (not server-marked) pass of, and nothing else: no
     * points, progress, stars or award. `credit` is what the settle step has just written to the pass row
     * (`updateQuizPoints` / `updateLevelQuizPoints`): the row carries it, so the newest row, which `getoldpoints` reads,
     * always holds the credit the quiz holds and a later submission never credits a difference twice. Stars are copied from
     * the newest stored attempt, not set to 0: a row with 0 stars would change the star totals that read a quiz's rows.
     * Its own result, pass flag and `verified` flag are the attempt's. A replay of the same submission (same learner, quiz
     * and start time) is stored once.
     */
    storeheldattempt = async (progress: any, progresstype: Progress, questionkey: string, user: Token, credit?: { points: number; fullpoints: number } | null) => {
        const { actualanswers } = progress;
        const held = await this.getnewestattempt(user.studentid, progress?.studentprogressreferenceid);
        const row = {
            ...progress,
            progresstype,
            studentprogressid: randomUUID(),
            resultpercentage: progress.passpercentage,
            actualanswers: undefined,
            starttime: progress.starttime ?? new Date(),
            points: credit ? credit.points : held ? held.points : progress.points,
            fullpoints: credit ? credit.fullpoints : held ? held.fullpoints : progress.fullpoints,
            scores: held ? held.scores : 0,
        };
        const natural = { studentid: row.studentid, studentprogressreferenceid: row.studentprogressreferenceid, starttime: row.starttime };
        const tnx = await dbinstance.getdbinstance().transaction();
        try {
            const [result, created] = await studentprogress.findOrCreate({ where: natural, defaults: { ...row }, transaction: tnx });
            if (created) {
                await insertquestion(result.studentprogressid, actualanswers, questionkey, tnx);
            }
            await tnx.commit();
            return result;
        } catch (err: any) {
            await tnx.rollback();
            if (err instanceof UniqueConstraintError) {
                // two requests racing on the same submission: the unique key did its job, so read the winner's row
                const existing = await studentprogress.findOne({ where: natural });
                if (existing) {
                    return existing;
                }
            }
            throw err;
        }
    }

    hasTried = async (user: Token, studentprogressreferenceid: string) => {
        const progress = await studentprogress.findOne({
            where: { studentprogressreferenceid, studentid: user?.studentid }
        });
        return progress
    }

    createlevelquizprogress = async (progress: any, level: levels, user: Token, passrule = false) => {
        const { actualanswers } = progress;
        const tempprogress = { ...progress };
        // tempprogress.endtime = new Date();
        tempprogress.progresstype = Progress.LEVELQUIZ;
        tempprogress.studentprogressid = randomUUID();
        tempprogress.marks = progress.marks;
        tempprogress.points = progress.points;
        tempprogress.fullpoints = progress.fullpoints;
        tempprogress.resultpercentage = progress.passpercentage;
        tempprogress.actualanswers = undefined;
        tempprogress.scores = this.calculatescore(progress.passpercentage);
        // As for the lesson quiz: an omitted starttime must not reach findOrCreate's `where` as undefined.
        tempprogress.starttime = tempprogress.starttime ?? new Date();
        const hasTried = await this.hasTried(user, progress?.studentprogressreferenceid);
        // get old points to adjust points
        const oldpoints = await this.getoldpoints(user.studentid, progress?.studentprogressreferenceid, progress.points) ?? null;
        // Rule on (as for the lesson quiz): a failed attempt dated before the newest stored attempt earns nothing and the
        // credit the quiz holds comes from the newer row, so it moves no points (the row is still saved).
        let staleattempt = false;
        if (passrule && !progress.ispass) {
            const newest = await this.getnewestattempt(user.studentid, progress?.studentprogressreferenceid);
            staleattempt = !!newest && new Date(newest.starttime).getTime() > new Date(tempprogress.starttime).getTime();
        }
        const natural = {
            studentid: tempprogress.studentid,
            studentprogressreferenceid: tempprogress.studentprogressreferenceid,
            starttime: tempprogress.starttime,
        };
        const tnx = await dbinstance.getdbinstance().transaction();
        let result: studentprogress;
        let created: boolean;
        const lessonbusiness = new LessonBusiness();
        try {
            // findOrCreate on the (studentid, studentprogressreferenceid, starttime) natural key, as for the lesson quiz,
            // so a resent result returns the existing row instead of failing on the unique key.
            [result, created] = await studentprogress.findOrCreate({
                where: natural,
                defaults: { ...tempprogress },
                transaction: tnx,
            });
            if (created) {
                await insertquestion(
                    result.studentprogressid,
                    actualanswers,
                    'levelquizquestionid',
                    tnx
                );
                if(!staleattempt && (!hasTried || oldpoints !== null)) {
                    // Rule on: the module is credited what the attempt earned (0 for a fail); rule off: the quiz's points, as before.
                    await lessonbusiness.updateLevelQuizReward(user, level, oldpoints, tnx, tempprogress.starttime, passrule ? progress.points : undefined)
                }
            }
            await lessonbusiness.setstudentactive(user, progress.studentprogressreferenceid, 4, tnx, tempprogress.starttime);
            await tnx.commit();
        } catch(err: any) {
            await tnx.rollback();
            // Two in-flight requests racing on the same submission: the unique key did its job, so read the winner's row.
            if (err instanceof UniqueConstraintError) {
                const existing = await studentprogress.findOne({ where: natural });
                if (existing) {
                    result = existing;
                    created = false;
                } else {
                    throw err;
                }
            } else {
                throw err;
            }
        }
        if (created) {
            // Only score a fresh save: a replay must not double-count.
            await lessonbusiness.addstudentlevelquizscores(user, level, tempprogress.starttime, tempprogress.scores);
        }
        await lessonbusiness.updateuserdailypointsBylevelquiz(level.levelid, user, tempprogress.starttime);
        return result;
    };

    createbaselinequestionprogress = async (progress: any, baseline: curriculumbaseline, user: Token) => {
        const { actualanswers } = progress;
        const tempprogress = { ...progress };
        // tempprogress.endtime = new Date();
        tempprogress.progresstype = Progress.BASELINEQUESTION;
        tempprogress.studentprogressid = randomUUID();
        tempprogress.marks = progress.marks;
        tempprogress.points = progress.points;
        tempprogress.fullpoints = progress.fullpoints;
        tempprogress.resultpercentage = progress.passpercentage;
        tempprogress.actualanswers = undefined;
        tempprogress.scores = this.calculatescore(progress.passpercentage);
        const tnx = await dbinstance.getdbinstance().transaction();
        let result: studentprogress;
        const lessonbusiness = new LessonBusiness();
        try {
            result = await studentprogress.create({
                ...tempprogress,
            }, {transaction: tnx});
            await insertquestion(
                result.studentprogressid,
                actualanswers,
                'baselinequestionid',
                tnx
            );
            await lessonbusiness.setstudentactive(user, progress.studentprogressreferenceid, 5, tnx, tempprogress.starttime);
            await tnx.commit();
        } catch(err: any) {
            await tnx.rollback();
            throw err;
        }
        // await lessonbusiness.addstudentlevelquizscores(user, level, tempprogress.starttime ?? new Date(),  tempprogress.scores);
        // await lessonbusiness.updateuserdailypointsBylevelquiz(level.levelid, user, tempprogress.starttime ?? new Date());
        return result;
    };

    createlessonpracticeprogress = async (progress: any, lesson: any, user: Token) => {
        const { actualanswers } = progress;
        const tempprogress: studentprogressAttributes = { ...progress };
        // tempprogress.endtime = new Date();
        tempprogress.progresstype = Progress.LESSONPRACTICE;
        tempprogress.studentprogressid = randomUUID();
        tempprogress.marks = progress.marks;
        tempprogress.points = progress.points;
        tempprogress.fullpoints = progress.fullpoints;
        tempprogress.resultpercentage = progress.passpercentage;
        tempprogress.actualanswers = undefined;
        tempprogress.scores = 0;
        // starttime is optional on the request (joi.date() without .required());
        // an omitted value must not reach findOrCreate's `where` as undefined
        // (sequelize 6.6.5 throws on that). Normalize once, up front, so every
        // later use of tempprogress.starttime is a real Date. A replay whose
        // starttime was omitted dedupes per-request (new Date() each time) —
        // same as the pre-fix behavior, since there is no natural key to match.
        tempprogress.starttime = tempprogress.starttime ?? new Date();
        const hasTried = await this.hasTried(user, progress?.studentprogressreferenceid);
        // get old points to adjust points
        const oldpoints = await this.getoldpoints(user.studentid, progress?.studentprogressreferenceid, progress.points) ?? null;
        const tnx = await dbinstance.getdbinstance().transaction();
        const lessonbusiness = new LessonBusiness();
        let result: studentprogress;
        let created: boolean;
        try {
            // findOrCreate on the (studentid, studentprogressreferenceid, starttime)
            // natural key so a replayed submission (at-least-once retry queue)
            // returns the existing row instead of creating a duplicate one.
            [result, created] = await studentprogress.findOrCreate({
                where: {
                    studentid: tempprogress.studentid,
                    studentprogressreferenceid: tempprogress.studentprogressreferenceid,
                    starttime: tempprogress.starttime,
                },
                defaults: {
                    ...tempprogress,
                },
                transaction: tnx,
            });
            if (created) {
                await insertquestion(
                    result.studentprogressid,
                    actualanswers,
                    'lessonpracticequestionid',
                    tnx
                );
                if(!hasTried || oldpoints !== null) {
                    await lessonbusiness.updateUserReward(user, lesson.lessonid, progress.points, oldpoints, tnx, tempprogress.starttime)
                }
            }
            await lessonbusiness.setstudentactive(user, progress.studentprogressreferenceid, 2, tnx, tempprogress.starttime);
            await tnx.commit();
        } catch(err: any) {
            await tnx.rollback();
            // A genuinely concurrent replay (two in-flight requests racing
            // on the same submission) can slip past findOrCreate's own
            // retry: our transaction's REPEATABLE READ snapshot is taken
            // on its first read, so the recovery SELECT inside findOrCreate
            // cannot see a sibling row committed by the other request after
            // that point, and it rethrows the raw UniqueConstraintError.
            // The unique index has already done its job (no duplicate row
            // exists) — fetch the winning row with a fresh, untransacted
            // read and treat this exactly like a losing findOrCreate, so
            // the caller still cannot tell a replay from a fresh save.
            if (err instanceof UniqueConstraintError) {
                const existing = await studentprogress.findOne({
                    where: {
                        studentid: tempprogress.studentid,
                        studentprogressreferenceid: tempprogress.studentprogressreferenceid,
                        starttime: tempprogress.starttime,
                    },
                });
                if (existing) {
                    result = existing;
                    created = false;
                } else {
                    throw err;
                }
            } else {
                throw err;
            }
        }
        if (created) {
            // Only score a fresh save — a replay must not double-count.
            await lessonbusiness.addstudentscores(user, lesson.lessonid, tempprogress.starttime, 0);
        }
        await lessonbusiness.updateuserdailypoints(lesson.lessonid, user, tempprogress.starttime);
        return result;
    };
    createlessonquizprogress = async (progress: any, lesson: any, user: Token, passrule = false) => {
        const { actualanswers } = progress;
        const tempprogress = { ...progress };
        // tempprogress.endtime = new Date();
        tempprogress.progresstype = Progress.LESSONQUIZ;
        tempprogress.studentprogressid = randomUUID();
        tempprogress.marks = progress.marks;
        tempprogress.points = progress.points;
        tempprogress.fullpoints = progress.fullpoints;
        tempprogress.resultpercentage = progress.passpercentage;
        tempprogress.actualanswers = undefined;
        tempprogress.scores = this.calculatescore(progress.passpercentage);
        // starttime is optional on the request (joi.date() without .required());
        // an omitted value must not reach findOrCreate's `where` as undefined
        // (sequelize 6.6.5 throws on that). Normalize once, up front, so every
        // later use of tempprogress.starttime is a real Date. A replay whose
        // starttime was omitted dedupes per-request (new Date() each time) —
        // same as the pre-fix behavior, since there is no natural key to match.
        tempprogress.starttime = tempprogress.starttime ?? new Date();
        const hasTried = await this.hasTried(user, progress?.studentprogressreferenceid);
        // get old points to adjust points
        const oldpoints = await this.getoldpoints(user.studentid, progress?.studentprogressreferenceid, progress.points) ?? null;
        // Rule on: a failed attempt dated before the newest stored attempt earns nothing and the credit the quiz
        // holds comes from the newer row, so it moves no points (the row is still saved).
        let staleattempt = false;
        if (passrule && !progress.ispass) {
            const newest = await this.getnewestattempt(user.studentid, progress?.studentprogressreferenceid);
            staleattempt = !!newest && new Date(newest.starttime).getTime() > new Date(tempprogress.starttime).getTime();
        }
        const tnx = await dbinstance.getdbinstance().transaction();
        const lessonbusiness = new LessonBusiness();
        let result: studentprogress;
        let created: boolean;
        try {
            // findOrCreate on the (studentid, studentprogressreferenceid, starttime)
            // natural key so a replayed submission (at-least-once retry queue)
            // returns the existing row instead of creating a duplicate one.
            [result, created] = await studentprogress.findOrCreate({
                where: {
                    studentid: tempprogress.studentid,
                    studentprogressreferenceid: tempprogress.studentprogressreferenceid,
                    starttime: tempprogress.starttime,
                },
                defaults: {
                    ...tempprogress,
                },
                transaction: tnx,
            });
            if (created) {
                await insertquestion(
                    result.studentprogressid,
                    actualanswers,
                    'lessonquizquestionid',
                    tnx
                );
                if(!staleattempt && (!hasTried || oldpoints !== null)) {
                    await lessonbusiness.updateUserReward(user, lesson.lessonid, progress.points, oldpoints, tnx, tempprogress.starttime)
                }
            }
            await lessonbusiness.setstudentactive(user, progress.studentprogressreferenceid, 3, tnx, tempprogress.starttime);
            await tnx.commit();
        } catch(err: any) {
            await tnx.rollback();
            // A genuinely concurrent replay (two in-flight requests racing
            // on the same submission) can slip past findOrCreate's own
            // retry: our transaction's REPEATABLE READ snapshot is taken
            // on its first read, so the recovery SELECT inside findOrCreate
            // cannot see a sibling row committed by the other request after
            // that point, and it rethrows the raw UniqueConstraintError.
            // The unique index has already done its job (no duplicate row
            // exists) — fetch the winning row with a fresh, untransacted
            // read and treat this exactly like a losing findOrCreate, so
            // the caller still cannot tell a replay from a fresh save.
            if (err instanceof UniqueConstraintError) {
                const existing = await studentprogress.findOne({
                    where: {
                        studentid: tempprogress.studentid,
                        studentprogressreferenceid: tempprogress.studentprogressreferenceid,
                        starttime: tempprogress.starttime,
                    },
                });
                if (existing) {
                    result = existing;
                    created = false;
                } else {
                    throw err;
                }
            } else {
                throw err;
            }
        }
        if (created) {
            // Only score a fresh save — a replay must not double-count
            // (this was the pre-existing replay double-count bug).
            await lessonbusiness.addstudentscores(user, lesson.lessonid, tempprogress.starttime, tempprogress.scores);
        }
        await lessonbusiness.updateuserdailypoints(lesson.lessonid, user, tempprogress.starttime);
        return result;
    }
    
    /**
     * Brings the credit a passed quiz holds up to the quiz's current points. Every counting pass row is updated, and the
     * newest stored attempt too (whatever it is), because `getoldpoints` reads the newest row: a row left at the old value
     * would be credited again on the next submission. Answers the values written, or null when there is no counting pass.
     */
    updateQuizPoints = async (lessonquiz: lessonquizzes, user: Token, transaction: Transaction) => {
        const lesson = await lessonquiz.getLesson();
        const points = lessonquiz.points ?? 0;
        const passes = await studentprogress.findAll({
            where: {
                studentid: user.studentid,
                studentprogressreferenceid: lessonquiz.lessonquizid,
                ispass: 1,
                ...countedpassclause()
            }
        });
        if (passes.length === 0) {
            return null;
        }
        const fullpoints = lesson.quizzes_points;
        await this.syncrows(passes, lessonquiz.lessonquizid, user, points, fullpoints, transaction);
        return { points, fullpoints };
    }
    private syncrows = async (passes: studentprogress[], referenceid: string, user: Token, points: number, fullpoints: number, transaction: Transaction) => {
        const newest = await this.getnewestattempt(user.studentid, referenceid);
        const rows = [...passes];
        if (newest && !rows.some((r) => r.studentprogressid === newest.studentprogressid)) {
            rows.push(newest);
        }
        for (const row of rows) {
            row.points = points;
            row.fullpoints = fullpoints;
            await row.save({fields: ['points', 'fullpoints'], transaction});
        }
    }
    updatePracticePoints = async (lessonpractice: lessonpractices, user: Token, transaction: Transaction) => {
        const lesson = await lessonpractice.getLesson();
        const points = lessonpractice.points ?? 0;
        const studentpracticeprogress = await studentprogress.findOne({
            where: {
                studentid: user.studentid,
                studentprogressreferenceid: lessonpractice.lessonpracticeid,
                ispass: 1
            }
        });
        if(studentpracticeprogress){
            studentpracticeprogress.points = points;
            studentpracticeprogress.fullpoints = lesson.practices_points;
            await studentpracticeprogress.save({fields: ['points', 'fullpoints'], transaction});
        }
    }
    updateLevelQuizPoints = async (level: levels, user: Token, transaction: Transaction) => {
        const points = level.quiz_points ?? 0;
        const passes = await studentprogress.findAll({
            where: {
                studentid: user.studentid,
                studentprogressreferenceid: level.levelid,
                ispass: 1,
                ...countedpassclause()
            }
        });
        if (passes.length === 0) {
            return null;
        }
        // The module quiz's own total, as its create path stores (not the whole module's points).
        await this.syncrows(passes, level.levelid, user, points, points, transaction);
        return { points, fullpoints: points };
    }

    getoldpoints = async (studentid: string | undefined, referenceid: string, newpoints: number) => {
        const lastprogress = await studentprogress.findOne({
            where: { studentid: studentid, studentprogressreferenceid: referenceid },
            order: [['starttime', 'DESC']]
        });
        // if the points is changed
        const oldpoints = lastprogress && (lastprogress?.points !== newpoints) ? lastprogress?.points : null;
        return oldpoints;
    }

    /** Rule on: the credit a passed quiz already holds is its pass row's points (null when that equals the quiz's current points). */
    getpassoldpoints = async (studentid: string | undefined, referenceid: string, newpoints: number) => {
        const pass = await studentprogress.findOne({
            where: { studentid, studentprogressreferenceid: referenceid, ispass: true, ...countedpassclause() },
            order: [['starttime', 'ASC']]
        });
        return pass && pass.points !== newpoints ? pass.points : null;
    }

    getnewestattempt = async (studentid: string | undefined, referenceid: string) => {
        return studentprogress.findOne({
            where: { studentid, studentprogressreferenceid: referenceid },
            order: [['starttime', 'DESC']]
        });
    }

    calculatescore = (percentage: number) => {
        if(
            percentage &&
            percentage >= 80 &&
            percentage < 91
        ){
            return 1;
        } else if(
            percentage &&
            percentage >= 91 &&
            percentage < 96
        ) {
            return 2;
        } else if(
            percentage &&
            percentage >= 96
        ) {
            return 3;
        } else {
            return 0;
        }
    }
}
