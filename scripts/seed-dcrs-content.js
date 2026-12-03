/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * DCRS demo content for the student API, mirroring edtech-lms-api's seed of the
 * same name: identical fixture IDs, so the two databases end up looking as they
 * would after a successful cloud-to-classroom sync.
 *
 * Usage: npm run seed:dcrs (requires ALLOW_DEMO_SEED=true)
 *        SEED_DEMO_PASSWORD='...' npm run seed:dcrs   (any non-local target)
 *
 * What this is: a real client deck — Mekong Inclusive Ventures' (MIV)
 * "Disabilities Capital Readiness" programme, Cohort II, "Module 1: Business
 * Vision & Goals" — loaded as a curriculum under a new corporate-themed school,
 * so a demo login can click through actual client content end to end. This is
 * separate from seed-demo-content.js (which stays generic/synthetic); the two
 * are independent and safe to run in either order or together.
 *
 * Why both databases need seeding: the tablet reads lessons from THIS api
 * (EXPO_PUBLIC_BASE_URL), not from the central LMS (EXPO_PUBLIC_SYNC_URL).
 * Content authored centrally reaches here over /sync/* in production. This
 * script short-circuits that for development only. It is not a substitute for
 * the sync, and the sync remains the only real content path.
 *
 * Fixture ID namespace: c0000000-0000-4000-8000-0000000000XX, distinct from
 * seed-demo-content.js's b-namespace so the two seeds never collide. The one
 * exception is `countries`: this script reuses seed-demo-content.js's Cambodia
 * row verbatim (same id, same values, INSERT IGNORE) so either seed can run
 * first and the other still finds it.
 *
 * Lesson VIDEO is still absent: lessonlearnings reference documents rows whose
 * .mp4 files exist nowhere, so a lesson opens but the player stays empty —
 * same accepted state as seed-demo-content.js.
 *
 * Ownership: every school and piece of content here is owned by the organisation `miv` (created if it is not
 * here, and refused if it was deleted: see lib/seed-organisations.js), and both logins and learners have the
 * school's id. Rows seeded before owners existed get their NULL owner filled, and the school, its class, the
 * owned content rows, the logins and the learners are checked after the INSERT IGNOREs. The rest (grades, levels,
 * lessons, practices and so on) is not checked: INSERT IGNORE skips a row whose parent is missing without a word.
 *
 * Idempotent: fixed UUIDs plus INSERT IGNORE.
 *
 * Content mode: `npm run seed:dcrs -- --content <dir> [--draft | --live] [--rename-lessons] [--dry-run]`
 * replaces the placeholder text with the real programme content from
 * `<dir>/content.json` (schema and rules in scripts/lib/dcrs-content-plan.js; the central
 * repo's scripts/dcrs-content-from-xlsx.js writes it). A file is ONE MODULE of the programme: the curriculum is
 * the programme (named by the file's `programme`), the grade is its one track (same name), and the module is a
 * level under that grade, in module order. Everything above still runs first, then the file's rows are upserted:
 * Module 1 over the fixed ids it always had, Module 2 and later over ids derived from their role paths (version-5
 * UUIDs; the same in both APIs). What the file does not name is hidden, reversibly, within the module's own level
 * only. A file that cannot be written as it stands is refused, exit 1, before anything is written. The folder is
 * only read. Re-running changes nothing. Without `--content` this script behaves exactly as described above.
 *  - The level switch is explicit. `--draft` writes the module's level switched off (levelstatus 0: built, not shown to
 *    learners); `--live` writes it switched on (levelstatus 1); both together are refused. With neither flag a level that
 *    is already in the database keeps its switch (the run does not write the column), and a NEW level (the first run of a
 *    module) is refused, with the reason. `--draft` is refused for Module 1, the delivered module. Run a draft module again
 *    with `--live` to switch it on.
 *  - Points follow central's rule: a level's points are its not-hidden lessons' total_points, plus its quiz_points only when the
 *    level has an active level-quiz question (a learner can earn them only through that quiz; this import writes none), and the
 *    grade's points are the sum over its levels that are switched on, so a draft module does not move a learner's progress.
 *  - `--rename-lessons`: a Module 2+ lesson is identified by its `order`; a run whose lesson in a slot has another English
 *    name than the one already there (hidden or not) is refused unless this flag says the rename is meant.
 *  - A Module 2+ file attaches to the curriculum and the grade that exist and is refused when they are absent
 *    (seed Module 1 first). The `programme` name and the empty description are written only to a curriculum or grade
 *    that is new or still holds this seed's own placeholder text (SEED_PLACEHOLDER in scripts/lib/dcrs-content-plan.js); any other
 *    row keeps its name and description (they are edited in the admin), for Module 1 and later modules alike, and when the file's
 *    name differs from the stored one the run says it is not applied, by length only, never the name.
 *    An existing curriculum or grade also keeps its switches (status and isdeleted): they are written only to a new row, and a
 *    row that is switched off or deleted stays so, with a notice.
 *  - The English text goes into the base columns and the Khmer text into `contenttranslations`
 *    rows (language km, keyed by the row, the field and, for options, the option id, each with
 *    the hash of the English it translates). The organisation's `contentlanguage` is set to
 *    `en` when it has none; any other language stops the run before anything is written.
 *    `--lang` is retired and refused. The database must have the translations migration.
 *  - `--dry-run` validates and prints the plan, with no database connection. It therefore cannot make the checks against rows that are
 *    already in the database (an existing question's shape, an existing lesson's pass mark, a kept video's document): those run only at the start
 *    of the real run, before any content write, and a refusal there writes nothing.
 *  - A Module 1 of several lessons: lesson 1 keeps the fixed ids it has always had; lessons 2 on (a Module 1 lesson with no `id`)
 *    take ids derived from `dcrs/m1/...` role paths, the same in both APIs, and the seed's own placeholder lessons 2 to 4 stay
 *    hidden. A lesson whose video is `keep: true` has no documents write at all.
 * The lesson video is not uploaded: its document row names the file the content gives (`dcrs-m1-l1.mp4`, `dcrs-m2-l1.mp4`, ...) and the
 * script prints the copy to make into the media folder (or says the lesson keeps the video its document row already has).
 */
const path = require("path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const md5 = require("crypto-js/md5");
const bcryptjs = require("bcryptjs");
const { ensureOrganisation, fillAndVerify } = require("./lib/seed-organisations");
const { planContent, SEED_PLACEHOLDER } = require("./lib/dcrs-content-plan");
const { applyPlan, preflight, readExisting, formatReport, curriculumNameLengths, formatCurriculumName } = require("./lib/dcrs-content-apply");
const { prepare, refuse, printDryRun, levelSwitchOf, describeSwitch, describeMedia, printNotices } = require("./lib/dcrs-content-cli");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

// The default is published in this public repo, so seeding any database that
// is not a throwaway local one with it creates a real account whose password
// anyone can read. Override it the way seed-local-dev.js takes
// SUPERADMIN_PASSWORD.
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "demo";
// Must match src/services/password.service.ts exactly: bcrypt(md5(password)),
// same crypto-js/md5 + bcryptjs libraries, same BCRYPT_ROUNDS (10). A plain
// md5() hash here would insert a row that fails login now that verifyPassword
// no longer falls back to raw MD5.
const PASSWORD_HASH = bcryptjs.hashSync(md5(DEMO_PASSWORD).toString(), 10);

// Identical to edtech-lms-api/scripts/seed-dcrs-content.js. Keep them in step.
// Numbering is shared across both scripts even where a given id has no use in
// this database (e.g. 04/curriculumcountry, which only edtech-lms-api writes)
// so that ids which exist in both stay numerically aligned.
const ID = {
  country: "b0000000-0000-4000-8000-000000000001", // reused verbatim from seed-demo-content.js
  standard: "c0000000-0000-4000-8000-000000000001",
  subject: "c0000000-0000-4000-8000-000000000002",
  curriculum: "c0000000-0000-4000-8000-000000000003",
  // 04 reserved for curriculumcountry (edtech-lms-api only)
  grade: "c0000000-0000-4000-8000-000000000005",
  level: "c0000000-0000-4000-8000-000000000006",
  school: "c0000000-0000-4000-8000-000000000007",
  lesson1: "c0000000-0000-4000-8000-000000000008",
  lesson2: "c0000000-0000-4000-8000-000000000009",
  lesson3: "c0000000-0000-4000-8000-00000000000a",
  lesson4: "c0000000-0000-4000-8000-00000000000b",
  doc1: "c0000000-0000-4000-8000-00000000000c",
  doc2: "c0000000-0000-4000-8000-00000000000d",
  doc3: "c0000000-0000-4000-8000-00000000000e",
  doc4: "c0000000-0000-4000-8000-00000000000f",
  learning1: "c0000000-0000-4000-8000-000000000010",
  learning2: "c0000000-0000-4000-8000-000000000011",
  learning3: "c0000000-0000-4000-8000-000000000012",
  learning4: "c0000000-0000-4000-8000-000000000013",
  practice1: "c0000000-0000-4000-8000-000000000014",
  practice2: "c0000000-0000-4000-8000-000000000015",
  practice3: "c0000000-0000-4000-8000-000000000016",
  practice4: "c0000000-0000-4000-8000-000000000017",
  quiz1: "c0000000-0000-4000-8000-000000000018",
  quiz2: "c0000000-0000-4000-8000-000000000019",
  quiz3: "c0000000-0000-4000-8000-00000000001a",
  quiz4: "c0000000-0000-4000-8000-00000000001b",
  studentUser: "c0000000-0000-4000-8000-00000000001c", // miv.demo schoolusers row
  student: "c0000000-0000-4000-8000-00000000001d", // miv.demo students row
  facilitatorUser: "c0000000-0000-4000-8000-00000000001e", // miv.facilitator schoolusers row
  facilitator: "c0000000-0000-4000-8000-00000000001f", // miv.facilitator students row
  q1: "c0000000-0000-4000-8000-000000000020",
  q2: "c0000000-0000-4000-8000-000000000021",
  q3: "c0000000-0000-4000-8000-000000000022",
  q4: "c0000000-0000-4000-8000-000000000023",
  q5: "c0000000-0000-4000-8000-000000000024",
  q6: "c0000000-0000-4000-8000-000000000025",
  q7: "c0000000-0000-4000-8000-000000000026",
  // lessonpracticequestions join rows — own ids, never derived by suffixing a
  // question id (that truncates to 36 chars and silently collides).
  pqLesson1: "c0000000-0000-4000-8000-000000000027",
  pqLesson2: "c0000000-0000-4000-8000-000000000028",
  pqLesson3: "c0000000-0000-4000-8000-000000000029",
  pqLesson4: "c0000000-0000-4000-8000-00000000002a",
  // lessonquizquestions join rows — same reasoning.
  qqLesson1: "c0000000-0000-4000-8000-00000000002b",
  qqLesson2Q2: "c0000000-0000-4000-8000-00000000002c",
  qqLesson2Q3: "c0000000-0000-4000-8000-00000000002d",
  qqLesson3Q4: "c0000000-0000-4000-8000-00000000002e",
  qqLesson3Q5: "c0000000-0000-4000-8000-00000000002f",
  qqLesson3Q6: "c0000000-0000-4000-8000-000000000030",
  qqLesson4: "c0000000-0000-4000-8000-000000000031",
};

// Identical helper to seed-demo-content.js: per-option questionoptioniscorrect,
// questioncorrectvalue stays null, option ids `${questionid}-opt-N`.
const opt = (i, text, correct, extra = {}) => ({
  questionoptionid: null,
  questionoptiontext: text,
  questionoptionvalue: text,
  questionoptioniscorrect: correct,
  questionoptionsequence: i,
  questionoptionistext: true,
  questionoptionisfraction: false,
  questionoptionisstaticfile: false,
  questionoptionfile: null,
  questionassociate: null,
  questionoptionnumeratorisstatic: false,
  questionoptionnumeratorvalue: "",
  questionoptiondenominatorisstatic: false,
  questionoptiondenominatorvalue: "",
  ...extra,
});

// Content verbatim from the client deck ("Module 1: Business Vision & Goals"),
// except Q1 — see note below. All templatetypeid 1 (MCQ single, text).
//
// questionfeedback: only q1 carries real feedback (Khmer), used by
// edtech-lms-ui's e2e/expo-smoke/practice-quiz.spec.ts, which is the only
// spec in that suite that answers a question deterministically (it always
// picks the known-wrong "Family and staff pull the same way" option for q1,
// both as this lesson's practice AND its quiz question). Every other
// question is left with no feedback (null) so the suite can also prove the
// generic i18n fallback still renders when questionfeedback is absent.
// Identical to edtech-lms-api/scripts/seed-dcrs-content.js — keep in lockstep.
const Q1_FEEDBACK = JSON.stringify({
  correctmessage: "ល្អណាស់! អ្នកយល់ច្បាស់ហើយ។",
  incorrectmessage: "សាកល្បងម្តងទៀត សូមពិនិត្យមេរៀនឡើងវិញ។",
});

const QUESTIONS = [
  {
    key: "q1",
    ident: "DCRS-M1-no-plan-sign",
    // Derived, not verbatim: composed from phrases on deck slide 3 ("no
    // plan" symptoms), not a direct quote of a single line.
    text: "Which of these is a sign of running a business with no plan?",
    options: [
      opt(1, "Putting out fires all day", true),
      opt(2, "Family and staff pull the same way", false),
      opt(3, "You know what is worth buying", false),
    ],
    feedback: Q1_FEEDBACK,
  },
  {
    key: "q2",
    ident: "DCRS-M1-which-is-vision",
    text: "Which one is a vision?",
    options: [
      opt(1, "We ran out of ice this morning.", false),
      opt(2, "To be the cleanest, most reliable vegetable stall in my district.", true),
      opt(3, "A customer complained about the price today.", false),
    ],
  },
  {
    key: "q3",
    ident: "DCRS-M1-vision-not-number",
    text: "A vision is a number you check every week.",
    options: [opt(1, "True", false), opt(2, "False", true)],
  },
  {
    key: "q4",
    ident: "DCRS-M1-which-goal-smart",
    text: "Which goal is SMART?",
    options: [
      opt(1, "Sell more vegetables.", false),
      opt(2, "Increase daily sales by 15% within 3 months.", true),
      opt(3, "Be the best shop in Battambang.", false),
      opt(4, "Get more customers soon.", false),
    ],
  },
  {
    key: "q5",
    ident: "DCRS-M1-missing-letter",
    text: 'This goal is missing one letter: “Increase daily sales by 15%.” Which?',
    options: [
      opt(1, "S — Specific", false),
      opt(2, "M — Measurable", false),
      opt(3, "A — Achievable", false),
      opt(4, "R — Relevant", false),
      opt(5, "T — Time-bound", true),
    ],
  },
  {
    key: "q6",
    ident: "DCRS-M1-hire-packer-smart",
    text: '“Hire 1 packer next month” is a SMART goal.',
    options: [opt(1, "True", true), opt(2, "False", false)],
  },
  {
    key: "q7",
    ident: "DCRS-M1-goal-needs-numbers",
    text: "You can set a real sales goal without knowing today's sales.",
    options: [opt(1, "True", false), opt(2, "False", true)],
  },
];

// What the placeholder pass above writes for each question, by id: the identifier and, per option, its text and whether it is correct.
// The content import reads it to tell a question that is still the placeholder (nothing to keep) from one an import has written.
const PLACEHOLDER_QUESTIONS = QUESTIONS.map((Q) => ({
  questionid: ID[Q.key],
  ident: Q.ident,
  options: Q.options.map((o) => ({ text: o.questionoptiontext, correct: o.questionoptioniscorrect })),
}));

async function main() {
  // Content mode (`--content <dir>`): arguments and content.json are checked first; a refusal exits 1 with nothing written.
  const { args, content } = prepare(process.argv.slice(2), ID);
  if (args.dryRun) {
    printDryRun(content, ID, { levelSwitch: levelSwitchOf(args), renameLessons: args.renameLessons });
    return;
  }
  if (process.env.ALLOW_DEMO_SEED !== "true") {
    console.error("Refusing to run: set ALLOW_DEMO_SEED=true to seed demo data. This replaces the old NODE_ENV check so UAT re-seeds are explicit and prod can never be seeded by accident.");
    process.exit(1);
  }
  const user = process.env.RPI_DB_USER;
  const password = process.env.RPI_DB_PASSWORD;
  if (!user || password === undefined) {
    console.error("Missing RPI_DB_USER or RPI_DB_PASSWORD in edtech-lms-rpi-api/.env");
    process.exit(1);
  }

  const conn = await mysql.createConnection({
    host: process.env.RPI_DB_HOST || "127.0.0.1",
    port: parseInt(String(process.env.RPI_DB_PORT || "3306"), 10),
    user,
    password,
    database: process.env.RPI_DB_NAME || "edtech_lms_rpi",
    // Content mode counts rows by affectedRows, which needs FOUND_ROWS off (see lib/dcrs-content-apply.js).
    ...(content ? { flags: ["-FOUND_ROWS"] } : {}),
  });

  const q = (sql, params = []) => conn.execute(sql, params);

  try {
    // The organisation everything below belongs to (created if it is not here yet).
    const organisationid = await ensureOrganisation(conn, "miv");

    // Content mode: the plan is a pure function of the file, and the database must be fit for it (the translations migration, the
    // organisation's base language, the rows' owner) before the placeholder pass or the content writes anything.
    // What the plan must know of the database (the grade's levels, the module's lesson slots) is read before the placeholder pass writes anything.
    let contentPlan = null;
    if (content) {
      try {
        const existing = await readExisting(conn, content, ID, PLACEHOLDER_QUESTIONS);
        contentPlan = planContent(content, ID, { organisationid, now: new Date(), levelSwitch: levelSwitchOf(args), renameLessons: args.renameLessons, existing });
      } catch (err) {
        refuse(err);
      }
      printNotices(contentPlan);
      await preflight(conn, contentPlan).catch(refuse);
    }
    // The curriculum's name before the placeholder pass can make it, by length only (the names are the client's text).
    const nameNote = contentPlan ? await curriculumNameLengths(conn, contentPlan) : null;

    await q(`INSERT IGNORE INTO countries (countryid, countryname, isdeleted) VALUES (?,?,0)`,
      [ID.country, "Cambodia"]);

    await q(`INSERT IGNORE INTO subjects (subjectid, subjectname, subjectstatus, subjectdescription, isdeleted, organisationid) VALUES (?,?,1,?,0,?)`,
      [ID.subject, "Business Foundations", "DCRS subject", organisationid]);

    await q(`INSERT IGNORE INTO curriculums (curriculumid, curriculumname, curriculumstatus, curriculumdescription, isdeleted, subjectid, organisationid) VALUES (?,?,1,?,0,?,?)`,
      [ID.curriculum, SEED_PLACEHOLDER.curriculumname, SEED_PLACEHOLDER.curriculumdescription, ID.subject, organisationid]);

    await q(`INSERT IGNORE INTO grades (gradeid, curriculumid, gradestatus, gradename, gradedescription, gradeorder, isdeleted, passing_points, points) VALUES (?,?,1,?,?,1,0,80,100)`,
      [ID.grade, ID.curriculum, SEED_PLACEHOLDER.gradename, SEED_PLACEHOLDER.gradedescription]);

    await q(`INSERT IGNORE INTO levels (levelid, gradeid, levelname, leveldescription, isdeleted, levelstatus, levelorder, passing_points, quiz_points, points) VALUES (?,?,?,?,0,1,1,80,20,100)`,
      [ID.level, ID.grade, "Module 1: Business Vision & Goals", "DCRS level"]);

    // uitheme 'corporate' distinguishes this school's client UI from the
    // 'kids' default the demo school uses. brandingconfig stays NULL.
    await q(`INSERT IGNORE INTO schools (schoolid, schoolname, countryid, curriculums, isdeleted, uitheme, organisationid) VALUES (?,?,?,?,0,?,?)`,
      [ID.school, "Mekong Inclusive Ventures", ID.country, JSON.stringify([ID.curriculum]), "corporate", organisationid]);

    // After the school: `standards.schoolid` has a foreign key to it, so inserted before the school exists (a fresh
    // database) the row was skipped silently and the class only appeared on a second run.
    await q(`INSERT IGNORE INTO standards (standardid, standardname, schoolname, schoolid, isdeleted) VALUES (?,?,?,?,0)`,
      [ID.standard, "MSME", "Mekong Inclusive Ventures", ID.school]);

    const lessons = [
      { id: ID.lesson1, name: "Why direction matters", order: 1, doc: ID.doc1, learning: ID.learning1, learningName: "Animation: No plan vs clear vision", learningDesc: "Shows the difference between running a business with no plan and one guided by a clear vision.", practice: ID.practice1, quiz: ID.quiz1, desc: "Why having a clear plan matters more than reacting to daily fires." },
      { id: ID.lesson2, name: "Your business vision", order: 2, doc: ID.doc2, learning: ID.learning2, learningName: "Animation: Your business vision", learningDesc: "Introduces what a business vision is and why it matters.", practice: ID.practice2, quiz: ID.quiz2, desc: "Defining a vision for your business beyond today's tasks." },
      { id: ID.lesson3, name: "Goals: the stepping stones (SMART)", order: 3, doc: ID.doc3, learning: ID.learning3, learningName: "Animation: Vague to SMART", learningDesc: "Walks through turning a vague goal into a SMART goal.", practice: ID.practice3, quiz: ID.quiz3, desc: "Turning vague hopes into SMART goals — Specific, Measurable, Achievable, Relevant, Time-bound." },
      { id: ID.lesson4, name: "Find your goals", order: 4, doc: ID.doc4, learning: ID.learning4, learningName: "Animation: Listen, dream, measure", learningDesc: "Guides listening to customers, dreaming about the future, and measuring progress toward a goal.", practice: ID.practice4, quiz: ID.quiz4, desc: "Setting your own SMART goal for your business." },
    ];

    for (const l of lessons) {
      await q(`INSERT IGNORE INTO lessons (lessonid, levelid, lessonname, lessondescription, practicecount, quizcount, lessonpasspercentage, lessonorder, lessonstatus, isdeleted, total_points, passing_points, learning_points, quizzes_points, practices_points)
               VALUES (?,?,?,?,1,1,80,?,1,0,100,80,20,40,40)`,
        [l.id, ID.level, l.name, l.desc, l.order]);

      // documenttypeid 2 = VIDEO. No file of this name exists in any bucket;
      // matches seed-demo-content.js's accepted empty-player state.
      await q(`INSERT IGNORE INTO documents (documentid, documenttypeid, documentname, documents3meta, isdeleted, documenttags, organisationid) VALUES (?,2,?,?,0,?,?)`,
        [l.doc, `dcrs-m1-l${l.order}.mp4`, JSON.stringify({ seeded: true, media: "absent" }), JSON.stringify(["dcrs"]), organisationid]);

      await q(`INSERT IGNORE INTO lessonlearnings (lessonlearningid, lessonlearningname, lessonlearningdescription, lessonlearningstatus, lessonid, documentid, lessonlearningorder, points) VALUES (?,?,?,1,?,?,1,20)`,
        [l.learning, l.learningName, l.learningDesc, l.id, l.doc]);

      await q(`INSERT IGNORE INTO lessonpractices (lessonpracticeid, lessonid, lessonpracticeorder, lessonpracticestatus, lessonpracticename, lessonpracticedescription, points) VALUES (?,?,1,1,?,?,40)`,
        [l.practice, l.id, `${l.name} practice`, "DCRS practice set"]);

      await q(`INSERT IGNORE INTO lessonquizzes (lessonquizid, lessonid, lessonquizorder, lessonquizname, lessonquizstatus, lessonquizdescription, points) VALUES (?,?,1,?,1,?,40)`,
        [l.quiz, l.id, `${l.name} quiz`, "DCRS quiz"]);
    }

    for (const Q of QUESTIONS) {
      const id = ID[Q.key];

      // Give every option an id unique to its question, and point each
      // associate at the option it belongs to (QuestionAssociate.questionoptionid).
      const options = Q.options.map((o, j) => {
        const questionoptionid = `${id}-opt-${j + 1}`;
        return {
          ...o,
          questionoptionid,
          questionassociate: o.questionassociate
            ? { ...o.questionassociate, questionoptionid }
            : null,
        };
      });

      await q(`INSERT IGNORE INTO questions (questionid, questionheading, questionoptions, questiontext, questiondistractors, questionfile, templatetypeid, isdeleted, questionstatus, questionidentifier, questiontags, questioncorrectvalue, questionfeedback, organisationid)
               VALUES (?,?,?,?,?,?,1,0,1,?,?,?,?,?)`,
        [id, JSON.stringify({ headingtext: Q.text, headingfile: null }), JSON.stringify(options), Q.text,
         JSON.stringify([]), null, Q.ident, JSON.stringify(["demo", "dcrs"]), null, Q.feedback ?? null, organisationid]);
    }

    // Practice/quiz mapping (own join-row ids; order restarts at 1 per lesson).
    const PRACTICE_MAP = [
      { practice: ID.practice1, joinId: ID.pqLesson1, questions: [ID.q1] },
      { practice: ID.practice2, joinId: ID.pqLesson2, questions: [ID.q2] },
      { practice: ID.practice3, joinId: ID.pqLesson3, questions: [ID.q4] },
      { practice: ID.practice4, joinId: ID.pqLesson4, questions: [ID.q7] },
    ];
    for (const m of PRACTICE_MAP) {
      let order = 1;
      for (const questionid of m.questions) {
        await q(`INSERT IGNORE INTO lessonpracticequestions (lessonpracticequestionid, lessonpracticeid, lessonpracticequestionstatus, questionid, lessonpracticequestionorder) VALUES (?,?,1,?,?)`,
          [m.joinId, m.practice, questionid, order++]);
      }
    }

    const QUIZ_MAP = [
      { quiz: ID.quiz1, entries: [{ joinId: ID.qqLesson1, questionid: ID.q1 }] },
      { quiz: ID.quiz2, entries: [{ joinId: ID.qqLesson2Q2, questionid: ID.q2 }, { joinId: ID.qqLesson2Q3, questionid: ID.q3 }] },
      { quiz: ID.quiz3, entries: [{ joinId: ID.qqLesson3Q4, questionid: ID.q4 }, { joinId: ID.qqLesson3Q5, questionid: ID.q5 }, { joinId: ID.qqLesson3Q6, questionid: ID.q6 }] },
      { quiz: ID.quiz4, entries: [{ joinId: ID.qqLesson4, questionid: ID.q7 }] },
    ];
    for (const m of QUIZ_MAP) {
      let order = 1;
      for (const e of m.entries) {
        await q(`INSERT IGNORE INTO lessonquizquestions (lessonquizquestionid, lessonquizid, questionid, lessonquizquestionstatus, lessonquizquestionorder) VALUES (?,?,?,1,?)`,
          [e.joinId, m.quiz, e.questionid, order++]);
      }
    }

    // curriculumids (plural) is what the app actually filters on — see the
    // comment in seed-demo-content.js. Set it on both DCRS logins.
    const CURRICULUM_IDS = JSON.stringify([ID.curriculum]);

    // schooluserrole: 3 = teacher, 4 = student (matches seed-demo-users.sql).
    await q(`INSERT IGNORE INTO schoolusers (schooluserid, schoolusername, schooluserpasswordhash, schooluserrole, schooluserstatus, schoolname, isdisabled, schoolid) VALUES (?,?,?,4,1,?,0,?)`,
      [ID.studentUser, "miv.demo", PASSWORD_HASH, "Mekong Inclusive Ventures", ID.school]);
    await q(`INSERT IGNORE INTO students (studentid, studentfirstname, studentlastname, genderid, city, country, state, curriculumid, curriculumids, isactive, schooluserid, gradeid, startinglevelid, studentcurrentlevelid, studentcurrentlessonid, standard, schoolname, is_teacher_acc, schoolid)
             VALUES (?,?,?,2,?,?,?,?,?,1,?,?,?,?,?,?,?,0,?)`,
      [ID.student, "Sreymom", "Prak", "Battambang", "Cambodia", "Battambang", ID.curriculum, CURRICULUM_IDS, ID.studentUser, ID.grade, ID.level, ID.level, ID.lesson1, ID.standard, "Mekong Inclusive Ventures", ID.school]);

    await q(`INSERT IGNORE INTO schoolusers (schooluserid, schoolusername, schooluserpasswordhash, schooluserrole, schooluserstatus, schoolname, isdisabled, schoolid) VALUES (?,?,?,3,1,?,0,?)`,
      [ID.facilitatorUser, "miv.facilitator", PASSWORD_HASH, "Mekong Inclusive Ventures", ID.school]);
    await q(`INSERT IGNORE INTO students (studentid, studentfirstname, studentlastname, genderid, city, country, state, curriculumid, curriculumids, isactive, schooluserid, gradeid, startinglevelid, studentcurrentlevelid, studentcurrentlessonid, standard, schoolname, is_teacher_acc, schoolid)
             VALUES (?,?,?,1,?,?,?,?,?,1,?,?,?,?,?,?,?,1,?)`,
      [ID.facilitator, "MIV", "Facilitator", "Battambang", "Cambodia", "Battambang", ID.curriculum, CURRICULUM_IDS, ID.facilitatorUser, ID.grade, ID.level, ID.level, ID.lesson1, ID.standard, "Mekong Inclusive Ventures", ID.school]);

    // INSERT IGNORE leaves a row seeded before curriculumids was set as it was: repair only the NULLs, of this seed's own learners.
    await q(`UPDATE students SET curriculumids = JSON_ARRAY(curriculumid) WHERE studentid IN (?,?) AND curriculumids IS NULL`,
      [ID.student, ID.facilitator]);

    // Content mode: the real text over the placeholder rows, in one transaction, then counted.
    const contentReport = contentPlan ? await applyPlan(conn, contentPlan) : null;

    // INSERT IGNORE turns a refused row into a silent skip, and leaves rows seeded before owners existed as they
    // were: fill the NULL owners and school ids of this seed's own rows, then check every one is there.
    await fillAndVerify(conn, [
      { table: "schools", key: "schoolid", ids: [ID.school], column: "organisationid", value: organisationid },
      { table: "subjects", key: "subjectid", ids: [ID.subject], column: "organisationid", value: organisationid },
      { table: "curriculums", key: "curriculumid", ids: [ID.curriculum], column: "organisationid", value: organisationid },
      { table: "documents", key: "documentid", ids: [ID.doc1, ID.doc2, ID.doc3, ID.doc4], column: "organisationid", value: organisationid },
      { table: "questions", key: "questionid", ids: QUESTIONS.map((Q) => ID[Q.key]), column: "organisationid", value: organisationid },
      { table: "standards", key: "standardid", ids: [ID.standard], column: "schoolid", value: ID.school },
      { table: "schoolusers", key: "schooluserid", ids: [ID.studentUser, ID.facilitatorUser], column: "schoolid", value: ID.school },
      { table: "students", key: "studentid", ids: [ID.student, ID.facilitator], column: "schoolid", value: ID.school },
    ]);

    const [[c]] = await conn.query(`
      SELECT (SELECT COUNT(*) FROM lessons WHERE levelid = ?)   AS lessons,
             (SELECT COUNT(*) FROM questions WHERE questionidentifier LIKE 'DCRS-%') AS questions,
             (SELECT COUNT(*) FROM students WHERE schoolname = 'Mekong Inclusive Ventures') AS students`,
      [ID.level]);

    console.log("DCRS content seeded into the student API database.");
    console.log(`  lessons ${c.lessons} | questions ${c.questions} | students ${c.students}`);
    console.log(`  logins (password ${DEMO_PASSWORD}): miv.demo, miv.facilitator`);
    if (contentReport) {
      console.log(`DCRS content applied from ${path.basename(path.resolve(args.content))}/content.json (base ${contentPlan.baseLanguage}, translations ${contentPlan.translationLanguage}):`);
      console.log(formatReport(contentReport));
      console.log(`  module ${contentPlan.module.number}: level order ${contentPlan.module.levelorder}, ${describeSwitch(contentPlan.module.levelstatus, levelSwitchOf(args))}`);
      console.log(`  points: the level ${contentPlan.module.levelpoints}, the grade ${contentPlan.module.gradepoints} (its levels that are switched on)`);
      console.log(formatCurriculumName(nameNote));
      for (const m of contentPlan.media) console.log(describeMedia(m));
    } else {
      console.log("  Lesson videos will not play: no media is seeded.");
    }
  } finally {
    await conn.end();
  }
}

// Run as a script; a spec may require this file for its id map without seeding anything.
if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { ID, QUESTIONS, PLACEHOLDER_QUESTIONS };
