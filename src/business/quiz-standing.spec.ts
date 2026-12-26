import { quizStanding } from "./quiz-standing";

describe("how one learner stands at one quiz", () => {
  it("rounds the best result to two decimals before it asks whether that passes", () => {
    expect(quizStanding([79.996])).toStrictEqual({ status: "done", attempts: 1, best_percentage: 80 });
    expect(quizStanding([79.994])).toStrictEqual({ status: "inProgress", attempts: 1, best_percentage: 79.99 });
  });

  it("has no best and is still to do with no try", () => {
    expect(quizStanding([])).toStrictEqual({ status: "todo", attempts: 0, best_percentage: null });
  });
});
