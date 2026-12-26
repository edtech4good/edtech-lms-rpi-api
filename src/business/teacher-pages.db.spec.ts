import { StudentBusiness } from "src/business/student.business";
import { Config } from "src/config";
import { contenttranslations } from "src/models/data-models/contenttranslations";
import { curriculums } from "src/models/data-models/curriculums";
import { grades } from "src/models/data-models/grades";
import { initModels } from "src/models/data-models/init-models";
import { lessonquizquestions } from "src/models/data-models/lessonquizquestions";
import { lessonquizzes } from "src/models/data-models/lessonquizzes";
import { lessons } from "src/models/data-models/lessons";
import { levelquizquestions } from "src/models/data-models/levelquizquestions";
import { levels } from "src/models/data-models/levels";
import { organisations } from "src/models/data-models/organisations";
import { questions } from "src/models/data-models/questions";
import { rpiuseraccess } from "src/models/data-models/rpiuseraccess";
import { schools } from "src/models/data-models/school";
import { schoolusers } from "src/models/data-models/schoolusers";
import { standards } from "src/models/data-models/standards";
import { studentactives } from "src/models/data-models/studentactives";
import { studentawards } from "src/models/data-models/studentawards";
import { studentcertificates } from "src/models/data-models/studentcertificates";
import { studentlessonsprogress } from "src/models/data-models/studentlessonsprogress";
import { studentlevelsprogress } from "src/models/data-models/studentlevelsprogress";
import { studentpoints } from "src/models/data-models/studentpoints";
import { studentprogress } from "src/models/data-models/studentprogress";
import { studentprogressquestions } from "src/models/data-models/studentprogressquestions";
import { students } from "src/models/data-models/students";
import { dbinstance } from "src/services/dbservice";
import { teacherPagesCases } from "src/test-support/teacher-pages-cases";
import { at, CLASS, fixtureRows, GRADE, LESSON, LEVEL, QUIZ, SCHOOL, STUDENT } from "src/test-support/teacher-pages-fixture";

/**
 * The cases of teacher-pages.spec.ts on a real MySQL schema: the same rows, the same expected answers. Dates, grouped
 * MAX, JSON columns and booleans are the database's own here.
 *
 * This spec writes rows, so it runs ONLY when TEACHER_PAGES_DB_SPEC=1 is set AND the configured database name
 * contains "_scratch_" (a throwaway database built by the migrations). Anywhere else the whole file is skipped. Every
 * row it creates is removed again in afterAll.
 */
const dbname = Config.fortyk.api.rpi.database.name;
const enabled = process.env.TEACHER_PAGES_DB_SPEC === "1" && /_scratch_/.test(dbname);
const suite = enabled ? describe : describe.skip;

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const MODELS: Record<string, any> = { // eslint-disable-line @typescript-eslint/no-explicit-any
  organisations,
  schools,
  standards,
  curriculums,
  grades,
  levels,
  lessons,
  lessonquizzes,
  questions,
  lessonquizquestions,
  levelquizquestions,
  schoolusers,
  students,
  rpiuseraccess,
  studentactives,
  studentprogress,
  studentprogressquestions,
  studentlessonsprogress,
  studentlevelsprogress,
  studentpoints,
  studentawards,
  studentcertificates,
  contenttranslations,
};

suite("the teacher pages on MySQL", () => {
  const written: Array<[string, Row[]]> = [];

  const insert = async (rows: Record<string, Row[]>) => {
    const sequelize = dbinstance.getdbinstance();
    for (const [name, more] of Object.entries(rows)) {
      written.push([name, more]);
      if (name !== "students") {
        await MODELS[name].bulkCreate(more);
        continue;
      }
      // the fixture has a learner record whose login row is missing, which the database's own key would refuse
      await sequelize.transaction(async (transaction) => {
        await sequelize.query("SET FOREIGN_KEY_CHECKS = 0", { transaction });
        try {
          await students.bulkCreate(more as never, { transaction });
        } finally {
          await sequelize.query("SET FOREIGN_KEY_CHECKS = 1", { transaction });
        }
      });
    }
  };

  const clear = async () => {
    for (const [name, rows] of [...written].reverse()) {
      const key = MODELS[name].primaryKeyAttribute as string;
      if (rows.length) await MODELS[name].destroy({ where: { [key]: rows.map((r) => r[key]) } });
    }
    written.length = 0;
  };

  beforeAll(async () => {
    initModels(dbinstance.getdbinstance());
    await insert(fixtureRows());
  });

  afterAll(async () => {
    await clear();
    await dbinstance.getdbinstance().close();
  });

  teacherPagesCases(() => ({
    queries: async (run) => {
      const spy = jest.spyOn(dbinstance.getdbinstance(), "query");
      try {
        await run();
        return spy.mock.calls.length;
      } finally {
        spy.mockRestore();
      }
    },
    insert,
  }));

  it("the two older teacher routes answer with the fields a teacher page shows", async () => {
    // the statistics are of the latest passed lesson: mark one try of quiz 2 as passed
    await studentprogress.update({ ispass: 1 }, { where: { studentid: STUDENT.busy, studentprogressreferenceid: QUIZ.q2, starttime: at(16, 8) } });
    expect(await new StudentBusiness().getstudentstats(STUDENT.busy)).toStrictEqual([
      {
        studentid: STUDENT.busy,
        studentfirstname: "ចន្ទា",
        standard: CLASS.k2,
        lastlogin: at(16, 8),
        currentlessonname: "Family words",
        currentlessonorder: 2,
        currentlessonid: LESSON.l2,
        currentlevelid: LEVEL.m1,
        currentlevelname: "Module one",
        currentlevelorder: 1,
        currentgradename: "Beginner",
        currentgradeorder: 1,
        currentgradeid: GRADE.beginner,
      },
    ]);
    const listed = await new StudentBusiness().getstudentbyschool({ schoolid: SCHOOL.x2 });
    expect(listed).toStrictEqual([{ studentid: STUDENT.otherschool, studentfirstname: "Theary", standard: CLASS.k2 }]);
  });
});
