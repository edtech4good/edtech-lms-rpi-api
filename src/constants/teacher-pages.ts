/**
 * The thresholds of the teacher pages (`GET teacher/classes...` and `GET teacher/learners/:studentid`).
 * The pass mark of a quiz is not here: it is `COMPLETED_PERCENTAGE`, as everywhere.
 */

/** The window of "lately": what is recent, who is active, and after how long without activity a learner is inactive. */
export const RECENT_DAYS = 7;

/** A learner is stuck on a quiz with this many tries or more and no pass. */
export const STUCK_TRIES = 3;

/** A quiz is hard when at least this many learners have tried it ... */
export const HARD_MIN_TRIED = 3;

/** ... and at least one in this many of them has not passed it yet. */
export const HARD_NOT_PASSED_ONE_IN = 3;
