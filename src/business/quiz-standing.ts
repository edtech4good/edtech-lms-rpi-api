import { COMPLETED_PERCENTAGE } from "src/models/enums/constant.enum";

export type ActivityStatus = "done" | "inProgress" | "todo";

export interface QuizStanding {
  status: ActivityStatus;
  attempts: number;
  best_percentage: number | null;
}

/**
 * How one learner stands at one quiz (a lesson quiz or a module quiz), from the result percentage of every try of
 * theirs: every row is a try, `best_percentage` is the highest with two decimals (null with no try), and the quiz is
 * `done` when that best is COMPLETED_PERCENTAGE or more, `inProgress` when there is a try below it and `todo` with no
 * try. The learner's own pages and the teacher pages both use this, so they cannot disagree.
 */
export const quizStanding = (results: number[]): QuizStanding => {
  const attempts = results.length;
  const best_percentage = attempts === 0 ? null : Number(Math.max(...results).toFixed(2));
  const status: ActivityStatus =
    best_percentage !== null && best_percentage >= COMPLETED_PERCENTAGE ? "done" : attempts > 0 ? "inProgress" : "todo";
  return { status, attempts, best_percentage };
};
