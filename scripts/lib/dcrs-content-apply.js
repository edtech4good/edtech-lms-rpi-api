/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * The database half of `seed:dcrs -- --content <dir>`: runs a plan from
 * dcrs-content-plan.js on a mysql2/promise connection, in one transaction, counts what
 * each table gained, changed and hid, and checks the result by count.
 *
 * Verbatim twin: edtech-lms-api/scripts/lib/dcrs-content-apply.js and
 * edtech-lms-rpi-api/scripts/lib/dcrs-content-apply.js stay byte-identical (a spec in each
 * repo pins the hash).
 *
 * The connection must be opened with the FOUND_ROWS flag removed (`flags: ["-FOUND_ROWS"]`),
 * so that `affectedRows` of an INSERT ... ON DUPLICATE KEY UPDATE is 1 for a new row, 2 for
 * a row whose values changed and 0 for one that already had them, and of an UPDATE is the
 * number of rows it actually changed. That is what makes a second run report all zeros.
 *
 * Before it writes anything `preflight` checks, read-only, that the database has the translations table and the
 * organisation's `contentlanguage` column, that the organisation's content language is `en` or still unset, and that
 * the seed rows the translations hang from belong to that organisation (or to nobody yet). Inside the transaction
 * `applyPlan` then sets `contentlanguage` to `en` when it is unset (a different language stops the run), writes the
 * plan, and checks every translation row by its key, text and hash.
 *
 * A module after the first attaches to the curriculum and the grade Module 1 made: `preflight` refuses the run, naming which is
 * missing, when the plan's `requires` rows are not in the database. `curriculumNameLengths` is how the seed says, without
 * printing the client's text, whether the run changes the curriculum's name or keeps the stored one.
 *
 * `readExisting` is what the seed reads, read-only, BEFORE it plans (and before its placeholder pass): the curriculum's and the grade's name and
 * description (the plan writes them only to a new row or one still holding the seed's placeholder, and keeps any other), the grade's levels (whether
 * each is switched on, its points, whether it has a level quiz) and the module's lesson slots as they are (their pass marks and counts
 * too), so that the plan can keep an existing level's switch, require one for a new level, compute the grade's points over the live levels,
 * and refuse a lesson slot that would change meaning or a file that would leave an existing lesson impossible to complete.
 *
 * These checks run against rows, so they run only in a real run: the dry run (`--dry-run`) opens no database connection and cannot make
 * them. They are made at the start of the real run, before any content write, and a refusal there writes nothing.
 */
const { statementOf, slotsOf, lessonSlotsOf, questionIdsOf, isSeedPlaceholder, TRANSLATION_LANGUAGE, ContentRefused } = require("./dcrs-content-plan");

const blank = () => ({ inserted: 0, updated: 0, unchanged: 0, hidden: 0 });

const base = (plan) => plan.baseLanguage;

/** The organisation's content language, locked for the rest of the transaction when `lock` is set; throws ContentRefused when it is another language than the plan's base. */
async function organisationLanguage(conn, plan, lock) {
  const [rows] = await conn.execute(`SELECT contentlanguage FROM organisations WHERE organisationid = ?${lock ? " FOR UPDATE" : ""}`, [plan.organisationid]);
  if (rows.length === 0) throw new ContentRefused(["the organisation these rows belong to is not in the database"]);
  const language = rows[0].contentlanguage;
  if (language !== null && language !== undefined && String(language).toLowerCase() !== base(plan)) {
    throw new ContentRefused([
      `the organisation's content language is "${language}", and this import writes ${base(plan)} as the base text with the ${plan.translationLanguage} text as translations; ` +
        "change the organisation's content language by hand first if that is what you want, or use a different organisation",
    ]);
  }
  return language ?? null;
}

/**
 * What the plan needs to know of the database (see planContent's `existing`): every level of the grade, and the module's lesson slots
 * that exist. Read-only; nothing is written. A grade that is not there yet simply has no levels.
 */
async function readExisting(conn, content, ID, placeholders = []) {
  const slots = slotsOf(ID, content.module.number);
  // The programme's two rows as they are now (null when absent): the plan keeps their name and description unless they are still the seed's placeholder, and says (in a notice) when one is switched off or deleted.
  const [curriculumRows] = await conn.execute("SELECT curriculumname, curriculumdescription, curriculumstatus, isdeleted FROM curriculums WHERE curriculumid = ?", [ID.curriculum]);
  const [gradeRows] = await conn.execute("SELECT gradename, gradedescription, gradestatus, isdeleted FROM grades WHERE gradeid = ?", [ID.grade]);
  // The stored Khmer name of each (null when there is no row, undefined when the translations table is missing): the plan says, and does not apply, a Khmer name that differs.
  const khmerName = async (tablename, rowid, field) => {
    let rows;
    try {
      [rows] = await conn.execute(
        "SELECT `text` FROM `contenttranslations` WHERE `tablename` = ? AND `rowid` = ? AND `field` = ? AND `subkey` = ? AND `language` = ?",
        [tablename, rowid, field, "", TRANSLATION_LANGUAGE],
      );
    } catch (err) {
      // A database without the translations table is for `preflight` to refuse, with its own message (run the migrations first); here the Khmer
      // name is simply not known (undefined: the plan says nothing about it). Any other error, and this error from any other statement, is thrown.
      if (err && err.code === "ER_NO_SUCH_TABLE") return undefined;
      throw err;
    }
    return rows.length === 0 ? null : rows[0].text;
  };
  const curriculum =
    curriculumRows.length === 0
      ? null
      : { curriculumname: curriculumRows[0].curriculumname, curriculumdescription: curriculumRows[0].curriculumdescription, curriculumstatus: curriculumRows[0].curriculumstatus, isdeleted: curriculumRows[0].isdeleted, km: await khmerName("curriculums", ID.curriculum, "curriculumname") };
  const grade =
    gradeRows.length === 0 ? null : { gradename: gradeRows[0].gradename, gradedescription: gradeRows[0].gradedescription, gradestatus: gradeRows[0].gradestatus, isdeleted: gradeRows[0].isdeleted, km: await khmerName("grades", ID.grade, "gradename") };
  // `levelquizrows`: the level's active level-quiz questions (the same "active" the student API reports as level_has_quiz); its quiz_points count only when there is one.
  const [levels] = await conn.execute(
    "SELECT l.levelid, l.levelstatus, l.isdeleted, l.points, l.quiz_points, " +
      "(SELECT COUNT(*) FROM `levelquizquestions` q WHERE q.`levelid` = l.`levelid` AND q.`levelquizquestionstatus` = 1) AS levelquizrows " +
      "FROM `levels` l WHERE l.`gradeid` = ?",
    [ID.grade],
  );
  const lessonids = lessonSlotsOf(slots).map((l) => l.id);
  const [lessons] = await conn.execute(
    "SELECT lessonid, lessonname, isdeleted, total_points, passing_points, learning_points, quizzes_points, practices_points, practicecount, quizcount " +
      `FROM \`lessons\` WHERE \`lessonid\` IN (${lessonids.map(() => "?").join(", ")})`,
    lessonids,
  );
  // The module's question slots that exist: which sets (practice, quiz) hold each by an active join row, and its stored options (what a
  // learner's answers were given against). The plan refuses a file that would change either of them.
  const questionids = questionIdsOf(slots);
  const marks = questionids.map(() => "?").join(", ");
  const [questionRows] = await conn.execute(`SELECT questionid, questionidentifier, questionoptions FROM \`questions\` WHERE \`questionid\` IN (${marks})`, questionids);
  const [practiceJoins] = await conn.execute(
    `SELECT DISTINCT questionid FROM \`lessonpracticequestions\` WHERE \`lessonpracticequestionstatus\` = 1 AND \`questionid\` IN (${marks})`,
    questionids,
  );
  const [quizJoins] = await conn.execute(
    `SELECT DISTINCT questionid FROM \`lessonquizquestions\` WHERE \`lessonquizquestionstatus\` = 1 AND \`questionid\` IN (${marks})`,
    questionids,
  );
  const inPractice = new Set(practiceJoins.map((r) => r.questionid));
  const inQuiz = new Set(quizJoins.map((r) => r.questionid));
  const optionsOf = (raw) => {
    try {
      const value = typeof raw === "string" ? JSON.parse(raw) : raw;
      return Array.isArray(value) ? value : null;
    } catch {
      return null;
    }
  };
  // `placeholders` is what the seed's own placeholder pass writes for each question ({ questionid, ident, options: [{ text, correct }] }).
  // `placeholder` marks a stored question that is still exactly that (see isSeedPlaceholder): it has no meaning yet to keep.
  const seeded = new Map(placeholders.map((p) => [p.questionid, p]));
  const questions = questionRows.map((r) => {
    const options = optionsOf(r.questionoptions);
    return {
      questionid: r.questionid,
      roles: [...(inPractice.has(r.questionid) ? ["practice"] : []), ...(inQuiz.has(r.questionid) ? ["quiz"] : [])],
      options,
      placeholder: isSeedPlaceholder({ ident: r.questionidentifier, options }, seeded.get(r.questionid)),
    };
  });
  return { curriculum, grade, levels, lessons, questions };
}

/** Read-only checks before anything of the content is written; throws ContentRefused with the reason. */
async function preflight(conn, plan) {
  const [[tables]] = await conn.execute(
    "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND ((table_name = 'contenttranslations' AND column_name = 'sourcehash') OR (table_name = 'organisations' AND column_name = 'contentlanguage'))",
  );
  if (Number(tables.n) !== 2) {
    throw new ContentRefused(["this database has no contenttranslations table or no organisations.contentlanguage column; run the migrations first"]);
  }
  await organisationLanguage(conn, plan, false);
  // A module after the first attaches to the curriculum and the grade that are already there; it never creates them. A lesson whose video is kept needs the document row it keeps.
  const missing = [];
  const missingVideos = [];
  const deletedVideos = [];
  for (const { what, kept, table, pk, ids } of plan.requires ?? []) {
    const [[row]] = await conn.execute(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE \`${pk}\` IN (${ids.map(() => "?").join(", ")})`, ids);
    if (Number(row.n) !== ids.length) (kept ? missingVideos : missing).push(what);
    else if (kept) {
      // The row stays as it is, so a deleted one stays deleted: the lesson would show a video that is gone.
      const [[gone]] = await conn.execute(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE \`${pk}\` IN (${ids.map(() => "?").join(", ")}) AND \`isdeleted\` <> 0`, ids);
      if (Number(gone.n) !== 0) deletedVideos.push(what);
    }
  }
  const refusals = [];
  if (missing.length > 0) {
    refusals.push(`this file is module ${plan.module.number}, which attaches to the programme's existing ${missing.join(" and ")}, and this database has no such row; seed Module 1 first`);
  }
  if (missingVideos.length > 0) {
    refusals.push(`${missingVideos.join(" and ")} is kept as it is, and this database has no such document row; there is nothing to keep (name a video file for the lesson instead)`);
  }
  if (deletedVideos.length > 0) {
    refusals.push(`${deletedVideos.join(" and ")} is kept as it is, and that document row is marked deleted (isdeleted 1); a kept video is never un-deleted by this import`);
  }
  if (refusals.length > 0) throw new ContentRefused(refusals);
  for (const { table, pk, ids } of plan.owned) {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS n FROM \`${table}\` WHERE \`${pk}\` IN (${ids.map(() => "?").join(", ")}) AND \`organisationid\` IS NOT NULL AND \`organisationid\` <> ?`,
      [...ids, plan.organisationid],
    );
    if (Number(row.n) !== 0) throw new ContentRefused([`${row.n} ${table} row(s) of this seed belong to another organisation, so their translations cannot be this organisation's`]);
  }
}

/**
 * The curriculum's name before this run and after it, as lengths in characters (the names are the client's text, so the text is never
 * returned): `{ before: number | null, after: number, same: boolean, applied: boolean }`, `before` null when the curriculum is not in the database yet;
 * `applied` is whether the plan writes the file's name (false: the stored name is kept, see `plan.names`). Read-only.
 */
async function curriculumNameLengths(conn, plan) {
  const [rows] = await conn.execute("SELECT curriculumname FROM curriculums WHERE curriculumid = ?", [plan.curriculumid]);
  const length = (text) => [...String(text)].length;
  return {
    before: rows.length === 0 ? null : length(rows[0].curriculumname),
    after: length(plan.curriculumName),
    same: rows.length > 0 && rows[0].curriculumname === plan.curriculumName,
    applied: plan.names ? plan.names.curriculum : true,
  };
}

/** One line saying what the run does to the curriculum's name, by length only. */
function formatCurriculumName({ before, after, same, applied = true }) {
  if (before === null) return `  curriculum name: new, ${after} characters`;
  if (same) return `  curriculum name: unchanged, ${after} characters`;
  if (!applied) return `  curriculum name: kept as stored, ${before} characters; the file's name (${after} characters) differs and is not applied (names are changed in the admin)`;
  return `  curriculum name: renamed, ${before} characters before, ${after} after`;
}

/**
 * Runs `plan`. Returns `{ tables: { table: {inserted, updated, unchanged, hidden} } }`; rolls back and throws on any failure.
 * `beforeCommit(conn)`, when given, runs inside the transaction after the plan is written and checked and just before the commit,
 * on the same connection (it sees the plan's own writes); if it throws, everything the run wrote is rolled back.
 */
async function applyPlan(conn, plan, { beforeCommit } = {}) {
  const tables = {};
  const count = (table) => (tables[table] ??= blank());
  await conn.beginTransaction();
  try {
    // The base language comes first: nothing below means anything under another one.
    const was = await organisationLanguage(conn, plan, true);
    let setNow = 0;
    if (was === null) {
      const [result] = await conn.execute("UPDATE organisations SET contentlanguage = ? WHERE organisationid = ? AND contentlanguage IS NULL", [base(plan), plan.organisationid]);
      setNow = result.affectedRows;
    }
    const org = count("organisations");
    if (setNow === 1) org.updated += 1;
    else org.unchanged += 1;
    for (const step of plan.steps) {
      const { sql, params } = statementOf(step);
      const [result] = await conn.execute(sql, params);
      const c = count(step.table);
      if (step.kind === "upsert" || step.kind === "translate") {
        if (result.affectedRows === 1) c.inserted += 1;
        else if (result.affectedRows === 2) c.updated += 1;
        else c.unchanged += 1;
      } else {
        c.hidden += result.affectedRows;
      }
    }
    await verifyPlan(conn, plan);
    if (beforeCommit) await beforeCommit(conn);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
  return { tables };
}

/** The switch columns (isdeleted / status) a step's row is written with, as `[column, value]`. */
const switchesOf = (step) => step.update.filter((c) => /^(isdeleted|\w+status)$/.test(c)).map((c) => [c, step.values[c]]);

/**
 * Every row the plan upserts is there, and every row of it that exists and should be hidden is hidden:
 * counted, not assumed. (A join-row slot the plan hides may never have been created; that is not a failure.)
 */
async function verifyPlan(conn, plan) {
  const [[org]] = await conn.execute("SELECT COUNT(*) AS n FROM organisations WHERE organisationid = ? AND contentlanguage = ?", [plan.organisationid, base(plan)]);
  if (Number(org.n) !== 1) throw new Error("content check failed: the organisation does not have the base content language after the run");
  const byTable = new Map();
  for (const step of plan.steps) {
    if (step.kind === "translate") {
      // A translation is found by its key (an older row keeps its own id), and must be this organisation's, with this text and this hash.
      const v = step.values;
      const [[row]] = await conn.execute(
        "SELECT COUNT(*) AS n FROM `contenttranslations` WHERE `tablename` = ? AND `rowid` = ? AND `field` = ? AND `subkey` = ? AND `language` = ? AND `organisationid` = ? AND `sourcehash` = ? AND BINARY `text` = BINARY ?",
        [v.tablename, v.rowid, v.field, v.subkey, v.language, v.organisationid, v.sourcehash, v.text],
      );
      if (Number(row.n) !== 1) throw new Error(`content check failed: the ${v.language} translation of ${v.tablename}.${v.field} is not there as the plan wrote it`);
      continue;
    }
    // Rows of one table are counted together only when they are meant to carry the same switch values (a practice set written switched off sits beside one switched on).
    const key = `${step.kind}:${step.table}:${step.pk}:${step.kind === "upsert" ? JSON.stringify(switchesOf(step)) : ""}`;
    const entry = byTable.get(key) ?? { step, ids: [] };
    entry.ids.push(...(step.kind === "upsert" ? [step.id] : step.ids));
    byTable.set(key, entry);
  }
  const count = async (table, pk, ids, conditions) => {
    let where = `\`${pk}\` IN (${ids.map(() => "?").join(", ")})`;
    const params = [...ids];
    for (const [col, value] of conditions) {
      where += ` AND \`${col}\` = ?`;
      params.push(value);
    }
    const [[row]] = await conn.execute(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE ${where}`, params);
    return Number(row.n);
  };
  for (const { step, ids } of byTable.values()) {
    if (step.kind === "hide") {
      const there = await count(step.table, step.pk, ids, []);
      const done = await count(step.table, step.pk, ids, Object.entries(step.set));
      if (done !== there) throw new Error(`content check failed: ${step.table} has ${there - done} of ${there} rows the plan hid still showing`);
    } else {
      // A live row: each of the step's own switch columns (isdeleted / status) is the value the plan wrote.
      const switches = switchesOf(step);
      const n = await count(step.table, step.pk, ids, switches);
      if (n !== ids.length) throw new Error(`content check failed: ${step.table} has ${n} of the ${ids.length} rows the plan wrote`);
    }
  }
}

/** The per-table table, as text (table names only; no content). */
function formatReport(report) {
  const rows = Object.entries(report.tables);
  const width = Math.max(5, ...rows.map(([t]) => t.length));
  const line = (t, c) => `  ${t.padEnd(width)}  ${String(c.inserted).padStart(8)} ${String(c.updated).padStart(7)} ${String(c.unchanged).padStart(9)} ${String(c.hidden).padStart(6)}`;
  return [
    `  ${"table".padEnd(width)}  ${"inserted".padStart(8)} ${"updated".padStart(7)} ${"unchanged".padStart(9)} ${"hidden".padStart(6)}`,
    ...rows.map(([t, c]) => line(t, c)),
  ].join("\n");
}

module.exports = { applyPlan, verifyPlan, preflight, readExisting, formatReport, curriculumNameLengths, formatCurriculumName };
