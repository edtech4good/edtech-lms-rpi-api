/**
 * `seed:dcrs -- --content <dir>`: the plan a content.json turns into (a pure function of the
 * file: English in the base columns, Khmer as `contenttranslations` rows), what is refused, the
 * applier on a stand-in connection, and the command line.
 * The seed itself is run for real against scratch databases (see the change description).
 *
 * Khmer fixtures here are opaque runs of Khmer-block code points (consonants, the subscript
 * sign, vowels), not words: the specs need text that only a Khmer-aware check can tell from
 * ASCII, not text that means anything.
 */
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/* eslint-disable @typescript-eslint/no-var-requires */
const { ID, QUESTIONS, PLACEHOLDER_QUESTIONS } = require("../../scripts/seed-dcrs-content");
const {
  ContentRefused,
  LESSON_IDS,
  BASE_LANGUAGE,
  TRANSLATION_LANGUAGE,
  ANSWER_BEARING_FIELDS,
  MODULE_ID_NAMESPACE,
  MAX_LESSONS_LATER_MODULE,
  LESSON_TOTAL_POINTS,
  DEFAULT_QUIZ_POINTS,
  lessonPassingPoints,
  storedPassMark,
  asCorrectFlag,
  isSeedPlaceholder,
  SEED_PLACEHOLDER,
  OLD_SHAPE,
  validateContent,
  planContent,
  statementOf,
  slotsOf,
  idsOfSlots,
  uuidV5,
  moduleId,
  sourceHash,
  translationId,
  questionTexts,
  isAnswerBearing,
} = require("../../scripts/lib/dcrs-content-plan");
const { applyPlan, preflight, readExisting, formatReport, curriculumNameLengths, formatCurriculumName } = require("../../scripts/lib/dcrs-content-apply");
const { USAGE, parseArgs, levelSwitchOf, prepare, printNotices, printDryRun } = require("../../scripts/lib/dcrs-content-cli");
/* eslint-enable @typescript-eslint/no-var-requires */
import {
  ANSWER_BEARING_FIELDS as CONSTANT_ANSWER_BEARING_FIELDS,
  SUBKEY_MAX_LENGTH,
  TRANSLATABLE_FIELDS,
  sourceHash as constantSourceHash,
} from "../constants/content-translations";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ORG = "a0000000-0000-4000-8000-0000000000aa";
// The digest of the ids of Module 1's plan (one line "kind:table:id" per step, hides by their ids, in order), taken from the plan as it was
// before modules existed (the commit under this change) for the same file in its old shape. A change to any Module 1 id, or to the order
// the statements run in, changes it.
const MODULE_1_STEP_IDS_DIGEST = "e9b16197ddd9dd01808faefd8237e0a74097a472ff999716f897082875e11d6d";
const NOW = new Date("2026-10-28T09:30:15.123Z");
// Module 1's derived lesson slots (lesson 2 on), which a Module 1 file hides when it does not name them, and their ids.
const EXTRA_LESSONS: Json[] = slotsOf(ID, 1).extraLessons;
const EXTRA_QUESTIONS: string[] = EXTRA_LESSONS.flatMap((l) => [...l.practiceQuestions, ...l.quizQuestions]);
const EXTRA_IDS = new Set<string>([...EXTRA_QUESTIONS, ...EXTRA_LESSONS.flatMap((l) => idsOfSlots({ level: l.id, questions: [], lessons: [l] }))]);
// consonant + subscript sign + consonant + dependent vowel, then a second run; never a real word
const km = (tag: string) => `\u1780\u17d2\u1781\u17b6${tag}\u1782\u17d2\u1783\u17c1`;
const bi = (tag: string) => ({ en: `en ${tag}`, km: km(tag) });

const question = (ident: string, tag: string, options = 4, correct = 0): Json => ({
  ident,
  text: bi(`${tag} stem`),
  options: Array.from({ length: options }, (_, i) => ({ text: bi(`${tag} option ${i}`), correct: i === correct })),
});

const sample = (over: Json = {}): Json => ({
  programme: bi("programme"),
  module: { number: 1, name: bi("module") },
  lessons: [
    {
      id: ID.lesson1,
      order: 1,
      name: bi("lesson"),
      video: { ref: "REF-1", filename: "dcrs-m1-l1.mp4", source: "lesson_final.mp4" },
      practice: [question("DCRS-M1-P1", "p1"), question("DCRS-M1-P2", "p2")],
      quiz: [question("DCRS-M1-Q1", "q1", 4, 2), question("DCRS-M1-Q2", "q2", 3, 1)],
    },
  ],
  ...over,
});

const plan = (content: Json = sample(), now: Date = NOW) => planContent(content, ID, { organisationid: ORG, now });
const refusal = (content: unknown): string[] => {
  try {
    validateContent(content, ID);
  } catch (e) {
    expect(e).toBeInstanceOf(ContentRefused);
    return (e as { problems: string[] }).problems;
  }
  throw new Error("expected the content to be refused");
};

const translations = (p: Json): Json[] => p.steps.filter((s: Json) => s.kind === "translate").map((s: Json) => s.values);
const forRow = (p: Json, tablename: string, rowid: string): Json[] => translations(p).filter((v) => v.tablename === tablename && v.rowid === rowid);
const hidden = (p: Json) => Object.fromEntries(p.steps.filter((s: Json) => s.kind === "hide").map((s: Json) => [s.table, s.ids]));
const upserted = (p: Json, table: string): string[] => p.steps.filter((s: Json) => s.kind === "upsert" && s.table === table).map((s: Json) => s.id);

describe("the seed's id map and the plan's slots", () => {
  it("agree on the four lesson ids, and every slot id is distinct", () => {
    expect(LESSON_IDS).toEqual([ID.lesson1, ID.lesson2, ID.lesson3, ID.lesson4]);
    const slots = slotsOf(ID);
    const all: string[] = [...slots.questions];
    for (const l of slots.lessons) all.push(l.id, l.doc, l.learning, l.practice, l.quiz, ...l.practiceJoins, ...l.quizJoins);
    expect(new Set(all).size).toBe(all.length);
    // ids reserved for content mode never collide with an id the seed's own map hands out
    const seeded = new Set(Object.values(ID));
    const reserved = slots.lessons.flatMap((l: Json) => [...l.practiceJoins, ...l.quizJoins]).filter((id: string) => !seeded.has(id));
    // 12 practice joins (three more per lesson) and 9 quiz joins (the seed already had 1 + 2 + 3 + 1 of its own)
    expect(reserved).toHaveLength(21);
    expect(reserved[0]).toBe("c0000000-0000-4000-8000-000000000032");
    expect(reserved.at(-1)).toBe("c0000000-0000-4000-8000-000000000046");
    expect(slots.lessons[0].practiceJoins).toEqual([
      ID.pqLesson1,
      "c0000000-0000-4000-8000-000000000032",
      "c0000000-0000-4000-8000-000000000033",
      "c0000000-0000-4000-8000-000000000034",
    ]);
    expect(slots.lessons[0].quizJoins).toEqual([ID.qqLesson1, "c0000000-0000-4000-8000-000000000035", "c0000000-0000-4000-8000-000000000036", "c0000000-0000-4000-8000-000000000037"]);
  });
});

describe("the seed's placeholder questions", () => {
  it("are the seven questions of the seed, by id, with the identifier and the options (text, correct) its placeholder pass writes", () => {
    expect(PLACEHOLDER_QUESTIONS.map((p: Json) => p.questionid)).toEqual(slotsOf(ID).questions);
    expect(PLACEHOLDER_QUESTIONS.map((p: Json) => p.ident)).toEqual(QUESTIONS.map((q: Json) => q.ident));
    expect(PLACEHOLDER_QUESTIONS.map((p: Json) => p.options.length)).toEqual([3, 3, 2, 4, 5, 2, 2]);
    for (const p of PLACEHOLDER_QUESTIONS) expect(p.options.filter((o: Json) => o.correct === true)).toHaveLength(1);
  });
});

describe("planning a content file", () => {
  it("writes lesson 1 with its four questions and joins, and hides everything the file does not name", () => {
    const p = plan();
    expect(p.steps.filter((s: Json) => s.kind !== "translate").map((s: Json) => `${s.kind}:${s.table}`)).toEqual([
      "upsert:curriculums",
      "upsert:grades",
      "upsert:levels",
      "upsert:lessons",
      "upsert:documents",
      "upsert:lessonlearnings",
      "upsert:lessonpractices",
      "upsert:lessonquizzes",
      "upsert:questions",
      "upsert:questions",
      "upsert:questions",
      "upsert:questions",
      "upsert:lessonpracticequestions",
      "upsert:lessonpracticequestions",
      "upsert:lessonquizquestions",
      "upsert:lessonquizquestions",
      "hide:lessons",
      "hide:documents",
      "hide:lessonlearnings",
      "hide:lessonpractices",
      "hide:lessonquizzes",
      "hide:lessonpracticequestions",
      "hide:lessonquizquestions",
      "hide:questions",
    ]);
    expect(upserted(p, "lessons")).toEqual([ID.lesson1]);
    expect(upserted(p, "questions")).toEqual([ID.q1, ID.q2, ID.q3, ID.q4]);
    expect(upserted(p, "lessonpracticequestions")).toEqual([ID.pqLesson1, "c0000000-0000-4000-8000-000000000032"]);
    expect(upserted(p, "lessonquizquestions")).toEqual([ID.qqLesson1, "c0000000-0000-4000-8000-000000000035"]);
    const h = hidden(p);
    // the seed's placeholder lessons 2 to 4, then the derived slots of lesson 2 on (which may not exist in the database; hiding them then changes nothing)
    expect(h.lessons).toEqual([ID.lesson2, ID.lesson3, ID.lesson4, ...EXTRA_LESSONS.map((l) => l.id)]);
    expect(h.documents).toEqual([ID.doc2, ID.doc3, ID.doc4, ...EXTRA_LESSONS.map((l) => l.doc)]);
    expect(h.lessonlearnings).toEqual([ID.learning2, ID.learning3, ID.learning4, ...EXTRA_LESSONS.map((l) => l.learning)]);
    expect(h.lessonpractices).toEqual([ID.practice2, ID.practice3, ID.practice4, ...EXTRA_LESSONS.map((l) => l.practice)]);
    expect(h.lessonquizzes).toEqual([ID.quiz2, ID.quiz3, ID.quiz4, ...EXTRA_LESSONS.map((l) => l.quiz)]);
    expect(h.questions).toEqual([ID.q5, ID.q6, ID.q7, ...EXTRA_QUESTIONS]);
    // every join slot of lesson 1 not used, and every slot of the hidden lessons
    expect(h.lessonpracticequestions).not.toContain(ID.pqLesson1);
    expect(h.lessonpracticequestions).toContain(ID.pqLesson2);
    expect(h.lessonpracticequestions).toContain("c0000000-0000-4000-8000-000000000034");
    expect(h.lessonquizquestions).not.toContain(ID.qqLesson1);
    expect(h.lessonquizquestions).toEqual(expect.arrayContaining([ID.qqLesson2Q2, ID.qqLesson2Q3, ID.qqLesson3Q4, ID.qqLesson3Q5, ID.qqLesson3Q6, ID.qqLesson4]));
    // the hide steps set the reversible flag and nothing else
    expect(p.steps.filter((s: Json) => s.kind === "hide").map((s: Json) => s.set)).toEqual([
      { isdeleted: 1 },
      { isdeleted: 1 },
      { lessonlearningstatus: 0 },
      { lessonpracticestatus: 0 },
      { lessonquizstatus: 0 },
      { lessonpracticequestionstatus: 0 },
      { lessonquizquestionstatus: 0 },
      { isdeleted: 1 },
    ]);
  });

  it("puts the video's key in the document row and marks the media as coming from the folder", () => {
    const doc = plan().steps.find((s: Json) => s.table === "documents");
    expect(doc.values.documentname).toBe("dcrs-m1-l1.mp4");
    expect(JSON.parse(doc.values.documents3meta)).toEqual({ seeded: true, media: "folder" });
    expect(doc.update).toEqual(["documentname", "documents3meta", "isdeleted"]);
    expect(plan().media).toEqual([{ lessonid: ID.lesson1, order: 1, ref: "REF-1", keep: false, source: "lesson_final.mp4", filename: "dcrs-m1-l1.mp4" }]);
  });

  it("builds each question as a single-answer text question with the one correct option marked", () => {
    const q3 = plan().steps.find((s: Json) => s.table === "questions" && s.id === ID.q3);
    const options = JSON.parse(q3.values.questionoptions);
    expect(options.map((o: Json) => [o.questionoptionid, o.questionoptioniscorrect, o.questionoptionsequence])).toEqual([
      [`${ID.q3}-opt-1`, false, 1],
      [`${ID.q3}-opt-2`, false, 2],
      [`${ID.q3}-opt-3`, true, 3],
      [`${ID.q3}-opt-4`, false, 4],
    ]);
    expect(q3.values).toMatchObject({ templatetypeid: 1, isdeleted: 0, questionstatus: 1, questionidentifier: "DCRS-M1-Q1", questionfeedback: null, organisationid: ORG });
    expect(JSON.parse(q3.values.questionheading)).toEqual({ headingtext: "en q1 stem", headingfile: null });
    expect(q3.values.questiontext).toBe("en q1 stem");
    expect(q3.update).not.toContain("questionid");
    expect(q3.update).not.toContain("organisationid");
  });

  it("blanks every placeholder description and names the grade after the programme the file gives", () => {
    const p = plan();
    const row = (table: string) => p.steps.find((s: Json) => s.kind === "upsert" && s.table === table);
    for (const [table, column] of [
      ["curriculums", "curriculumdescription"],
      ["grades", "gradedescription"],
      ["levels", "leveldescription"],
      ["lessons", "lessondescription"],
      ["lessonlearnings", "lessonlearningdescription"],
      ["lessonpractices", "lessonpracticedescription"],
      ["lessonquizzes", "lessonquizdescription"],
    ]) {
      expect(row(table).values[column]).toBe("");
      // in the update list too, or a row the seed's placeholder pass made first would keep its placeholder
      expect(row(table).update).toContain(column);
    }
    expect(row("grades").values).toMatchObject({ gradeid: ID.grade, curriculumid: ID.curriculum, gradename: "en programme", gradestatus: 1, isdeleted: 0 });
    // a row's switches are never in the update list: a new row is inserted with them, an existing one keeps its own
    expect(row("grades").update).toEqual(["gradename", "gradedescription", "points"]);
    expect(row("curriculums").update).toEqual(["curriculumname", "curriculumdescription"]);
    expect(forRow(p, "grades", ID.grade).map((v) => [v.field, v.text])).toEqual([["gradename", km("programme")]]);
    // the grade comes after its curriculum and before the level that hangs from it
    const order = p.steps.map((s: Json) => s.table);
    expect(order.indexOf("grades")).toBeGreaterThan(order.indexOf("curriculums"));
    expect(order.indexOf("grades")).toBeLessThan(order.indexOf("levels"));
    // nothing of the seed's placeholder wording is left in what is written
    expect(JSON.stringify(p.steps.filter((s: Json) => s.kind !== "hide").map((s: Json) => s.values))).not.toMatch(/DCRS (curriculum|grade|level|lesson|practice set|quiz)|Cohort II/);
  });

  it("writes the English text into the base columns and no Khmer into them", () => {
    const p = plan();
    const row = (table: string) => p.steps.find((s: Json) => s.kind === "upsert" && s.table === table).values;
    expect(row("curriculums").curriculumname).toBe("en programme");
    expect(row("grades").gradename).toBe("en programme");
    expect(row("levels").levelname).toBe("en module");
    expect(row("lessons").lessonname).toBe("en lesson");
    expect(row("lessonlearnings").lessonlearningname).toBe("en lesson");
    expect(row("lessonpractices").lessonpracticename).toBe("en lesson");
    expect(row("lessonquizzes").lessonquizname).toBe("en lesson");
    const options = JSON.parse(row("questions").questionoptions);
    expect(options[0]).toMatchObject({ questionoptiontext: "en p1 option 0", questionoptionvalue: "en p1 option 0" });
    for (const step of p.steps.filter((x: Json) => x.kind === "upsert")) expect(JSON.stringify(step.values)).not.toMatch(/[\u1780-\u17ff]/);
    expect(p).toMatchObject({ baseLanguage: BASE_LANGUAGE, translationLanguage: TRANSLATION_LANGUAGE, organisationid: ORG });
    expect([BASE_LANGUAGE, TRANSLATION_LANGUAGE]).toEqual(["en", "km"]);
    expect(() => planContent(sample(), ID, { organisationid: ORG })).toThrow(ContentRefused); // no clock, no plan
    expect(() => planContent(sample(), ID, { organisationid: ORG, now: "not a date" })).toThrow(ContentRefused);
  });

  it("writes one km row for each Khmer text, keyed by row, field and option id, with the hash of the English", () => {
    const p = plan();
    const names = ["curriculums", "grades", "levels", "lessons", "lessonlearnings", "lessonpractices", "lessonquizzes"];
    const keyed = (v: Json) => `${v.tablename}/${v.rowid}/${v.field}/${v.subkey}`;
    const all = translations(p);
    expect(new Set(all.map(keyed)).size).toBe(all.length);
    // 7 names (curriculum, grade, level, lesson, learning item, practice, quiz) + 4 questions x (text + heading) + 15 options
    expect(all).toHaveLength(7 + 8 + 15);
    const lessonSlot = slotsOf(ID).lessons[0];
    expect(all.slice(0, 7).map(keyed)).toEqual([
      `curriculums/${ID.curriculum}/curriculumname/`,
      `grades/${ID.grade}/gradename/`,
      `levels/${ID.level}/levelname/`,
      `lessons/${lessonSlot.id}/lessonname/`,
      `lessonlearnings/${lessonSlot.learning}/lessonlearningname/`,
      `lessonpractices/${lessonSlot.practice}/lessonpracticename/`,
      `lessonquizzes/${lessonSlot.quiz}/lessonquizname/`,
    ]);
    for (const v of all.slice(0, 7)) expect(names).toContain(v.tablename);
    expect(forRow(p, "lessons", ID.lesson1)).toEqual([
      {
        translationid: translationId("lessons", ID.lesson1, "lessonname", "", "km"),
        organisationid: ORG,
        tablename: "lessons",
        rowid: ID.lesson1,
        field: "lessonname",
        subkey: "",
        language: "km",
        text: km("lesson"),
        sourcehash: createHash("sha256").update("en lesson", "utf8").digest("hex"),
        lastupdated: "2026-10-28 09:30:15.123",
      },
    ]);
    // the third question of the file takes q3; its options are keyed by the option ids the question row carries
    const q3 = forRow(p, "questions", ID.q3);
    expect(q3.map((v) => [v.field, v.subkey])).toEqual([
      ["questiontext", ""],
      ["headingtext", ""],
      ["questionoptiontext", `${ID.q3}-opt-1`],
      ["questionoptiontext", `${ID.q3}-opt-2`],
      ["questionoptiontext", `${ID.q3}-opt-3`],
      ["questionoptiontext", `${ID.q3}-opt-4`],
    ]);
    expect(q3.map((v) => v.text)).toEqual([km("q1 stem"), km("q1 stem"), ...[0, 1, 2, 3].map((i) => km(`q1 option ${i}`))]);
    const stored = p.steps.find((s: Json) => s.table === "questions" && s.id === ID.q3).values;
    const stem = JSON.parse(stored.questionheading).headingtext;
    expect(q3[1].sourcehash).toBe(createHash("sha256").update(stem, "utf8").digest("hex"));
    const stored3 = JSON.parse(stored.questionoptions);
    q3.slice(2).forEach((v, i) => {
      expect(stored3[i].questionoptionid).toBe(v.subkey);
      expect(v.sourcehash).toBe(createHash("sha256").update(stored3[i].questionoptiontext, "utf8").digest("hex"));
    });
    expect(all.every((v) => v.language === "km" && v.organisationid === ORG && v.subkey.length <= SUBKEY_MAX_LENGTH)).toBe(true);
  });

  it("hashes the exact English UTF-8 text, with no normalising, and agrees with the API's own function", () => {
    const text = " caf\u00e9\u00a0 \n\ttwo lines \u2713 \ud83d\ude00 ";
    expect(sourceHash(text)).toBe(constantSourceHash(text));
    expect(sourceHash(text)).toBe(createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex"));
    const c = sample();
    c.lessons[0].name = { en: text, km: km("odd") };
    const row = translations(plan(c)).find((v) => v.tablename === "lessons")!;
    expect(row.sourcehash).toBe(constantSourceHash(text));
    expect(plan(c).steps.find((s: Json) => s.table === "lessons").values.lessonname).toBe(text);
  });

  it("only plans rows for fields the API accepts as translations, and never for a text an answer is graded by", () => {
    for (const v of translations(plan())) expect(TRANSLATABLE_FIELDS[v.tablename]).toContain(v.field);
    expect(ANSWER_BEARING_FIELDS).toEqual(CONSTANT_ANSWER_BEARING_FIELDS);
    // the readiness questions are template 1: nothing they carry is answer-bearing
    expect(translations(plan()).filter((v) => isAnswerBearing(1, v.field))).toEqual([]);
    // the same texts as a template whose answer is the typed text: the question text and the options go, the heading stays
    const q = question("DCRS-M1-P1", "p1");
    const fields = (template: number) => questionTexts(template, ID.q1, q).map((t: Json) => t.field);
    expect(fields(1)).toEqual(["questiontext", "headingtext", "questionoptiontext", "questionoptiontext", "questionoptiontext", "questionoptiontext"]);
    expect(fields(21)).toEqual(["headingtext"]);
    expect(fields(8)).toEqual(["headingtext", "questionoptiontext", "questionoptiontext", "questionoptiontext", "questionoptiontext"]);
    expect(fields(23)).toEqual(fields(8));
  });

  it("carries a question's feedback messages when the file has them, as the base text and as km rows", () => {
    const c = sample();
    c.lessons[0].practice[0].feedback = { correctmessage: bi("well done"), incorrectmessage: bi("look again") };
    c.lessons[0].practice[1].feedback = { incorrectmessage: bi("only this one") };
    const p = plan(c);
    expect(JSON.parse(p.steps.find((s: Json) => s.table === "questions" && s.id === ID.q1).values.questionfeedback)).toEqual({ correctmessage: "en well done", incorrectmessage: "en look again" });
    expect(JSON.parse(p.steps.find((s: Json) => s.table === "questions" && s.id === ID.q2).values.questionfeedback)).toEqual({ incorrectmessage: "en only this one" });
    expect(p.steps.find((s: Json) => s.table === "questions" && s.id === ID.q3).values.questionfeedback).toBeNull();
    expect(forRow(p, "questions", ID.q1).filter((v) => v.field === "feedback").map((v) => [v.subkey, v.text])).toEqual([
      ["correctmessage", km("well done")],
      ["incorrectmessage", km("look again")],
    ]);
    expect(forRow(p, "questions", ID.q2).filter((v) => v.field === "feedback").map((v) => v.subkey)).toEqual(["incorrectmessage"]);
    expect(refusal({ ...sample(), lessons: [{ ...sample().lessons[0], practice: [{ ...question("DCRS-M1-P1", "p1"), feedback: { other: bi("x") } }] }] })).toEqual([
      "lessons[0].practice[0].feedback.other is not a message (correctmessage, incorrectmessage)",
    ]);
  });

  it("gives a translation the same id on every run, so the same file seeds the same rows in both APIs", () => {
    const ids = translations(plan()).map((v) => v.translationid);
    expect(ids).toEqual(translations(plan(sample(), new Date("2030-01-01T00:00:00Z"))).map((v) => v.translationid));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(translationId("lessons", ID.lesson1, "lessonname", "", "km")).not.toBe(translationId("lessons", ID.lesson1, "lessonname", "", "en"));
  });

  it("a lesson with fewer questions hides the join slots and question ids it no longer uses", () => {
    const c = sample();
    c.lessons[0].practice = [question("DCRS-M1-P1", "p1")];
    c.lessons[0].quiz = [];
    const p = plan(c);
    expect(upserted(p, "questions")).toEqual([ID.q1]);
    expect(hidden(p).questions).toEqual([ID.q2, ID.q3, ID.q4, ID.q5, ID.q6, ID.q7, ...EXTRA_QUESTIONS]);
    expect(hidden(p).lessonquizquestions).toContain(ID.qqLesson1);
    expect(hidden(p).lessonpracticequestions).not.toContain(ID.pqLesson1);
    expect(hidden(p).lessonpracticequestions).toContain("c0000000-0000-4000-8000-000000000032");
  });

  it("naming another lesson brings it back: it is upserted live instead of hidden", () => {
    const c = sample();
    c.lessons.push({ id: ID.lesson2, order: 2, name: bi("two"), video: { ref: "REF-2", filename: "dcrs-m1-l2.mp4" }, practice: [], quiz: [question("DCRS-M1-Q3", "q3")] });
    const p = plan(c);
    expect(upserted(p, "lessons")).toEqual([ID.lesson1, ID.lesson2]);
    const lesson2 = p.steps.find((s: Json) => s.table === "lessons" && s.id === ID.lesson2);
    expect(lesson2.values).toMatchObject({ isdeleted: 0, lessonstatus: 1, lessonorder: 2 });
    expect(lesson2.update).toEqual(expect.arrayContaining(["isdeleted", "lessonstatus"]));
    expect(hidden(p).lessons).toEqual([ID.lesson3, ID.lesson4, ...EXTRA_LESSONS.map((l) => l.id)]);
    expect(upserted(p, "lessonquizquestions")).toEqual([ID.qqLesson1, "c0000000-0000-4000-8000-000000000035", ID.qqLesson2Q2]);
    expect(upserted(p, "questions")).toEqual([ID.q1, ID.q2, ID.q3, ID.q4, ID.q5]);
  });

  it("is a pure function of the file: planning twice gives the same plan", () => {
    expect(plan()).toEqual(plan());
  });
});

describe("the programme", () => {
  const gradeStep = (p: Json) => p.steps.find((s: Json) => s.kind === "upsert" && s.table === "grades");
  const curriculumStep = (p: Json) => p.steps.find((s: Json) => s.kind === "upsert" && s.table === "curriculums");

  it("names the curriculum and the grade after the programme: English in the base column, Khmer as the km row with the hash of that English", () => {
    const p = plan();
    expect(curriculumStep(p).values.curriculumname).toBe("en programme");
    expect(gradeStep(p).values.gradename).toBe("en programme");
    for (const [table, rowid, field] of [
      ["curriculums", ID.curriculum, "curriculumname"],
      ["grades", ID.grade, "gradename"],
    ]) {
      expect(forRow(p, table, rowid)).toEqual([
        {
          translationid: translationId(table, rowid, field, "", "km"),
          organisationid: ORG,
          tablename: table,
          rowid,
          field,
          subkey: "",
          language: "km",
          text: km("programme"),
          sourcehash: createHash("sha256").update("en programme", "utf8").digest("hex"),
          lastupdated: "2026-10-28 09:30:15.123",
        },
      ]);
    }
    // nothing Khmer in the base columns, and one curriculum row and one grade row only
    expect(JSON.stringify(gradeStep(p).values)).not.toMatch(/[\u1780-\u17ff]/);
    expect(JSON.stringify(curriculumStep(p).values)).not.toMatch(/[\u1780-\u17ff]/);
    expect(translations(p).filter((v) => v.tablename === "grades")).toHaveLength(1);
    expect(translations(p).filter((v) => v.tablename === "curriculums")).toHaveLength(1);
  });

  it("never names the curriculum or the grade after the module: the module is the level", () => {
    const p = plan(sample({ module: { number: 1, name: bi("quite another title") } }));
    expect(curriculumStep(p).values.curriculumname).toBe("en programme");
    expect(gradeStep(p).values.gradename).toBe("en programme");
    expect(p.steps.find((s: Json) => s.kind === "upsert" && s.table === "levels").values.levelname).toBe("en quite another title");
    expect(forRow(p, "levels", ID.level).map((v) => [v.text, v.sourcehash])).toEqual([[km("quite another title"), sourceHash("en quite another title")]]);
    expect(forRow(p, "curriculums", ID.curriculum).map((v) => v.text)).toEqual([km("programme")]);
    // and the programme's own wording is nowhere else
    expect(JSON.stringify(p.steps.filter((s: Json) => s.table === "levels" || s.table === "lessons"))).not.toContain("en programme");
  });

  it("is accepted by the validator and refused when missing or not a pair of non-empty lines", () => {
    expect(() => validateContent(sample(), ID)).not.toThrow();
    const without = sample();
    delete without.programme;
    expect(refusal(without)).toEqual([
      'programme is missing; it is required, as "programme": { "en": "...", "km": "..." } (the curriculum and the grade are named after it)',
    ]);
    expect(refusal(sample({ programme: { en: "only english" } }))).toEqual(['programme needs a non-empty "en" and "km"']);
    expect(refusal(sample({ programme: { en: "  ", km: km("x") } }))).toEqual(['programme needs a non-empty "en" and "km"']);
    expect(refusal(sample({ programme: null }))).toEqual(['programme needs a non-empty "en" and "km"']);
    expect(refusal(sample({ programme: "text" }))).toEqual(['programme needs a non-empty "en" and "km"']);
    expect(refusal(sample({ programme: { en: "two\nlines", km: km("x") } }))).toEqual(["programme.en must be one line (it has a line break)"]);
    expect(refusal(sample({ programme: { en: "x", km: `${km("a")}\r\n${km("b")}` } }))).toEqual(["programme.km must be one line (it has a line break)"]);
    expect(refusal(sample({ programme: { en: "x\u2028y", km: km("x") } }))).toEqual(["programme.en must be one line (it has a line break)"]);
  });

  it("refuses a file in the old shape, with a message that names the new one", () => {
    const old = {
      programme: bi("programme"),
      curriculum: { name: bi("module") },
      level: { name: bi("module level") },
      lessons: sample().lessons,
    };
    expect(refusal(old)).toEqual([OLD_SHAPE]);
    expect(OLD_SHAPE).toContain('"programme": { "en", "km" } (required)');
    expect(OLD_SHAPE).toContain('"module": { "number": N, "name": { "en", "km" } }');
    // the old shape without a level, or without a programme, is the old shape too; and a new file that still carries one of the old keys is refused
    const { level, ...noLevel } = old; // eslint-disable-line @typescript-eslint/no-unused-vars
    expect(refusal(noLevel)).toEqual([OLD_SHAPE]);
    const { programme, ...noProgramme } = old; // eslint-disable-line @typescript-eslint/no-unused-vars
    expect(refusal(noProgramme)).toEqual([OLD_SHAPE]);
    expect(refusal(sample({ curriculum: { name: bi("module") } }))).toEqual([OLD_SHAPE]);
    expect(() => planContent(old, ID, { organisationid: ORG, now: NOW })).toThrow(ContentRefused);
  });

  it("refuses a module that is missing, has no usable number or no name", () => {
    const without = sample();
    delete without.module;
    expect(refusal(without)).toEqual(['module is missing; it is required, as "module": { "number": N, "name": { "en": "...", "km": "..." } }']);
    for (const number of [0, -1, 1.5, "2", null, undefined, NaN]) {
      expect(refusal(sample({ module: { number, name: bi("m") } }))).toEqual(["module.number must be a whole number from 1"]);
    }
    expect(refusal(sample({ module: { number: 1, name: { en: "only" } } }))).toEqual(['module.name needs a non-empty "en" and "km"']);
    expect(refusal(sample({ module: "Module 1" }))).toEqual(['module is missing; it is required, as "module": { "number": N, "name": { "en": "...", "km": "..." } }']);
  });
});

// ---- a module after the first ------------------------------------------------------------------

const laterSample = (number = 2, over: Json = {}): Json => ({
  programme: bi("programme"),
  module: { number, name: bi(`module ${number}`) },
  lessons: [
    {
      order: 1,
      name: bi("later one"),
      video: { ref: "REF-L1", filename: `dcrs-m${number}-l1.mp4`, source: "synthetic.mp4" },
      practice: [question(`DCRS-M${number}-P1`, "lp1"), question(`DCRS-M${number}-P2`, "lp2")],
      quiz: [question(`DCRS-M${number}-Q1`, "lq1", 3, 1)],
    },
    {
      order: 2,
      name: bi("later two"),
      video: { ref: "REF-L2", filename: `dcrs-m${number}-l2.mp4` },
      practice: [question(`DCRS-M${number}-P3`, "lp3")],
      quiz: [],
    },
  ],
  ...over,
});

const module1Ids = (): Set<string> => new Set<string>([...(Object.values(ID) as string[]), ...idsOfSlots(slotsOf(ID, 1))]);
/** The ids a plan writes or hides that belong to the module itself: every one but the programme's own rows (the curriculum and the grade). */
const moduleOwnIds = (p: Json): string[] =>
  p.steps
    .filter((s: Json) => !(s.kind === "upsert" && (s.table === "curriculums" || s.table === "grades")))
    .filter((s: Json) => !(s.kind === "translate" && (s.values.tablename === "curriculums" || s.values.tablename === "grades")))
    .flatMap((s: Json) => (s.kind === "hide" ? s.ids : [s.id]));

describe("version-5 ids", () => {
  it("uuidV5 is RFC 4122 version 5 (the specification's own example)", () => {
    // RFC 4122 appendix B names the DNS namespace; the value is the well-known uuid5(NAMESPACE_DNS, "python.org")
    expect(uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "python.org")).toBe("886313e1-3b8a-5372-9b90-0c9aee199e5d");
  });

  it("derives a module's ids from the pinned namespace and the role path, and the derivation never changes", () => {
    expect(MODULE_ID_NAMESPACE).toBe("5d7c3c0e-2b6a-4f0e-9a41-6e0c1f8d2a73");
    expect(moduleId(2, "lesson", 1)).toBe(uuidV5(MODULE_ID_NAMESPACE, "dcrs/m2/lesson/1"));
    // pinned, so that a change to the namespace or to the role paths (which would rename every later module) goes red
    expect(moduleId(2, "lesson", 1)).toBe("7b29725e-170d-5683-870a-081b71155e98");
    expect(moduleId(2, "level")).toBe("044fdb7c-67f6-598a-99f6-a241808437f5");
    expect(moduleId(2, "q", "practice", 1, 3)).toBe("02b9ef89-c357-5779-8ae9-51f410ae49ce");
    const slots = slotsOf(ID, 2);
    expect(slots.level).toBe(moduleId(2, "level"));
    expect(slots.lessons[0]).toMatchObject({
      n: 1,
      id: moduleId(2, "lesson", 1),
      doc: moduleId(2, "doc", 1),
      learning: moduleId(2, "learning", 1),
      practice: moduleId(2, "practice", 1),
      quiz: moduleId(2, "quiz", 1),
    });
    expect(slots.lessons[0].practiceJoins[2]).toBe(moduleId(2, "join", "practice", 1, 3));
    expect(slots.lessons[0].quizJoins[0]).toBe(moduleId(2, "join", "quiz", 1, 1));
    expect(slots.lessons[0].practiceQuestions[2]).toBe(moduleId(2, "q", "practice", 1, 3));
    expect(slots.lessons[11].quizQuestions[3]).toBe(moduleId(2, "q", "quiz", 12, 4));
    for (const id of idsOfSlots(slots)) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("gives a module 12 lesson slots of up to four practice and four quiz questions, and no id twice", () => {
    const slots = slotsOf(ID, 2);
    expect(slots.pooled).toBe(false);
    expect(slots.lessons).toHaveLength(MAX_LESSONS_LATER_MODULE);
    expect(slots.questions).toHaveLength(12 * 8);
    const all = idsOfSlots(slots);
    expect(new Set(all).size).toBe(all.length);
    // 1 level + 12 x (5 rows + 8 joins) + 96 questions
    expect(all).toHaveLength(1 + 12 * 13 + 96);
  });

  it("no id of one module equals an id of another module, or one of Module 1's fixed ids or the seed's id map", () => {
    const m1 = module1Ids();
    expect(m1.size).toBeGreaterThan(60);
    const seen = new Set<string>();
    let total = 0;
    for (const n of [2, 3, 4, 5, 9, 10, 11, 12, 21, 99, 100, 111]) {
      const ids = idsOfSlots(slotsOf(ID, n));
      total += ids.length;
      for (const id of ids) {
        expect(m1.has(id)).toBe(false);
        seen.add(id);
      }
    }
    expect(seen.size).toBe(total);
    // Module 1's own slots are the seed's fixed ids, not derived ones
    expect(slotsOf(ID, 1).level).toBe(ID.level);
    expect(slotsOf(ID).lessons.map((l: Json) => l.id)).toEqual(LESSON_IDS);
  });

  it("the plan itself refuses to run if a derived id ever equalled one of Module 1's", () => {
    // planContent asserts it; a clash cannot be built from the real namespace, so check the guard through a seed map that holds a derived id
    const hostile = { ...ID, extraThing: moduleId(2, "lesson", 1) };
    expect(() => planContent(laterSample(2), hostile, { organisationid: ORG, now: NOW })).toThrow(/not distinct from Module 1's fixed ids/);
    expect(() => planContent(laterSample(3), hostile, { organisationid: ORG, now: NOW })).not.toThrow();
  });
});

describe("planning a module after the first", () => {
  const p2 = (over: Json = {}, opts: Json = {}) => planContent(laterSample(2, over), ID, { organisationid: ORG, now: NOW, ...opts });

  it("pins Module 1's ids: the file Module 1 has always been written from gives exactly the same ids and statements in the same order", () => {
    // Module 1's derived lessons (2 on) came later: the hide steps name their slots too, and those are taken out here, so the digest still pins every fixed id.
    const ids = plan().steps.map((s: Json) => `${s.kind}:${s.table}:${s.kind === "hide" ? s.ids.filter((id: string) => !EXTRA_IDS.has(id)).join(",") : s.id}`);
    // the digest of this list is the one the plan produced before modules existed (computed from the commit this change was made on top of)
    expect(createHash("sha256").update(ids.join("\n")).digest("hex")).toBe(MODULE_1_STEP_IDS_DIGEST);
  });

  it("writes the module's own level under the existing grade: order = module number; without a switch the plan does not write levelstatus", () => {
    const level = p2().steps.find((s: Json) => s.kind === "upsert" && s.table === "levels");
    expect(level.id).toBe(moduleId(2, "level"));
    expect(level.values).toMatchObject({ gradeid: ID.grade, levelname: "en module 2", leveldescription: "", levelorder: 2, levelstatus: 1, isdeleted: 0 });
    expect(level.update).toEqual(["levelname", "leveldescription", "levelorder", "points", "isdeleted"]);
    // nothing is known of the database here (existing: null), so the switch is unknown; two lessons of 100 and no level quiz (the import writes none)
    expect(p2().module).toEqual({ number: 2, levelid: moduleId(2, "level"), levelorder: 2, levelstatus: null, levelpoints: 200, gradepoints: 200, levelIsNew: null });
    expect(plan(laterSample(7)).module).toMatchObject({ number: 7, levelorder: 7 });
    expect(plan(laterSample(7)).steps.find((s: Json) => s.table === "levels").values.levelorder).toBe(7);
    expect(forRow(p2(), "levels", moduleId(2, "level")).map((v) => [v.text, v.sourcehash])).toEqual([[km("module 2"), sourceHash("en module 2")]]);
  });

  it("with the draft switch the level is written switched off (levelstatus 0), and nothing else about the plan changes but the grade's points", () => {
    const draft = p2({}, { levelSwitch: "draft" });
    const live = p2({}, { levelSwitch: "live" });
    expect(draft.steps.find((s: Json) => s.table === "levels").values.levelstatus).toBe(0);
    expect(draft.steps.find((s: Json) => s.table === "levels").update).toContain("levelstatus");
    expect(draft.module.levelstatus).toBe(0);
    expect(live.steps.find((s: Json) => s.table === "levels").values.levelstatus).toBe(1);
    expect(live.module.levelstatus).toBe(1);
    const strip = (p: Json) => JSON.stringify(p.steps.filter((s: Json) => s.table !== "levels" && s.table !== "grades"));
    expect(strip(draft)).toBe(strip(live));
    // lessons are not switched off themselves: the level is what keeps them from learners
    expect(draft.steps.filter((s: Json) => s.table === "lessons" && s.kind === "upsert").every((s: Json) => s.values.lessonstatus === 1 && s.values.isdeleted === 0)).toBe(true);
    expect(planContent(sample(), ID, { organisationid: ORG, now: NOW, levelSwitch: "live" }).steps.find((s: Json) => s.table === "levels").values.levelstatus).toBe(1);
    for (const bad of ["yes", true, false, "Draft", 0]) {
      expect(() => planContent(laterSample(), ID, { organisationid: ORG, now: NOW, levelSwitch: bad })).toThrow(ContentRefused);
    }
    expect(() => planContent(laterSample(), ID, { organisationid: ORG, now: NOW, renameLessons: "yes" })).toThrow(ContentRefused);
  });

  it("puts every lesson, question and join under its own derived id, by role", () => {
    const p = p2();
    expect(upserted(p, "lessons")).toEqual([moduleId(2, "lesson", 1), moduleId(2, "lesson", 2)]);
    expect(upserted(p, "documents")).toEqual([moduleId(2, "doc", 1), moduleId(2, "doc", 2)]);
    expect(upserted(p, "lessonlearnings")).toEqual([moduleId(2, "learning", 1), moduleId(2, "learning", 2)]);
    expect(upserted(p, "lessonpractices")).toEqual([moduleId(2, "practice", 1), moduleId(2, "practice", 2)]);
    expect(upserted(p, "lessonquizzes")).toEqual([moduleId(2, "quiz", 1), moduleId(2, "quiz", 2)]);
    expect(upserted(p, "questions")).toEqual([
      moduleId(2, "q", "practice", 1, 1),
      moduleId(2, "q", "practice", 1, 2),
      moduleId(2, "q", "quiz", 1, 1),
      moduleId(2, "q", "practice", 2, 1),
    ]);
    expect(upserted(p, "lessonpracticequestions")).toEqual([moduleId(2, "join", "practice", 1, 1), moduleId(2, "join", "practice", 1, 2), moduleId(2, "join", "practice", 2, 1)]);
    expect(upserted(p, "lessonquizquestions")).toEqual([moduleId(2, "join", "quiz", 1, 1)]);
    const lesson = p.steps.find((s: Json) => s.kind === "upsert" && s.table === "lessons" && s.id === moduleId(2, "lesson", 2));
    expect(lesson.values).toMatchObject({ levelid: moduleId(2, "level"), lessonorder: 2, lessonname: "en later two", isdeleted: 0, lessonstatus: 1 });
    expect(p.steps.find((s: Json) => s.table === "documents").values.documentname).toBe("dcrs-m2-l1.mp4");
    expect(p.media).toEqual([
      { lessonid: moduleId(2, "lesson", 1), order: 1, ref: "REF-L1", keep: false, source: "synthetic.mp4", filename: "dcrs-m2-l1.mp4" },
      { lessonid: moduleId(2, "lesson", 2), order: 2, ref: "REF-L2", keep: false, source: null, filename: "dcrs-m2-l2.mp4" },
    ]);
    // a question's options are keyed by its own id
    const q = p.steps.find((s: Json) => s.table === "questions" && s.id === moduleId(2, "q", "quiz", 1, 1));
    expect(JSON.parse(q.values.questionoptions).map((o: Json) => o.questionoptionid)).toEqual([1, 2, 3].map((i) => `${moduleId(2, "q", "quiz", 1, 1)}-opt-${i}`));
    expect(q.values.questionidentifier).toBe("DCRS-M2-Q1");
  });

  it("a lesson is its order: the lesson of order 3 is slot 3 whatever the file lists before it", () => {
    const c = laterSample(2);
    c.lessons[0].order = 3;
    c.lessons[1].order = 1;
    const p = plan(c);
    // written in lesson order, each under the slot its order names
    expect(upserted(p, "lessons")).toEqual([moduleId(2, "lesson", 1), moduleId(2, "lesson", 3)]);
    expect(p.steps.find((s: Json) => s.table === "lessons" && s.id === moduleId(2, "lesson", 3)).values.lessonname).toBe("en later one");
    // the first-listed lesson (order 3) takes its practice questions from slot 3's own ids, not from the front of a pool
    expect(upserted(p, "questions")).toContain(moduleId(2, "q", "practice", 3, 2));
    expect(upserted(p, "questions")).not.toContain(moduleId(2, "q", "practice", 2, 1));
  });

  it("touches nothing of Module 1 or any other module: no write or hide of a Module 1 id, except the programme's own curriculum and grade rows", () => {
    const m1 = module1Ids();
    for (const levelSwitch of ["live", "draft"]) {
      const p = p2({}, { levelSwitch });
      for (const id of moduleOwnIds(p)) expect(m1.has(id)).toBe(false);
      const touched = p.steps.filter((s: Json) => s.kind !== "translate").flatMap((s: Json) => (s.kind === "hide" ? s.ids : [s.id])).filter((id: string) => m1.has(id));
      expect(touched).toEqual([ID.curriculum, ID.grade]);
      // everything the module hides is one of its own slots
      const own = new Set(idsOfSlots(slotsOf(ID, 2)));
      for (const step of p.steps.filter((s: Json) => s.kind === "hide")) for (const id of step.ids) expect(own.has(id)).toBe(true);
      // the same file as module 3 shares no id with it
      const other = new Set(moduleOwnIds(plan(laterSample(3))));
      for (const id of moduleOwnIds(p)) expect(other.has(id)).toBe(false);
    }
  });

  it("writes the curriculum and the grade (their names only while still the placeholder, and the grade's points) and no more: their other columns are not in the update list, so a draft module cannot publish the programme", () => {
    const p = p2();
    const c = p.steps.find((s: Json) => s.kind === "upsert" && s.table === "curriculums");
    const g = p.steps.find((s: Json) => s.kind === "upsert" && s.table === "grades");
    expect(c.update).toEqual(["curriculumname"]);
    expect(g.update).toEqual(["gradename", "points"]);
    expect(c.values.curriculumname).toBe("en programme");
    expect(g.values.gradename).toBe("en programme");
    expect(statementOf(c).sql).toMatch(/ON DUPLICATE KEY UPDATE `curriculumname` = VALUES\(`curriculumname`\)$/);
    expect(p.requires).toEqual([
      { what: "curriculum", table: "curriculums", pk: "curriculumid", ids: [ID.curriculum] },
      { what: "grade", table: "grades", pk: "gradeid", ids: [ID.grade] },
    ]);
    expect(plan().requires).toEqual([]);
    expect(p.curriculumName).toBe("en programme");
  });

  it("gives the programme's two translation rows the ids Module 1 gives them, and every other row a version-5 id from its role path", () => {
    const m1 = translations(plan());
    const p = p2();
    const rows = translations(p);
    for (const table of ["curriculums", "grades"]) {
      expect(rows.find((v) => v.tablename === table)!.translationid).toBe(m1.find((v) => v.tablename === table)!.translationid);
    }
    const lessonRow = rows.find((v) => v.tablename === "lessons" && v.rowid === moduleId(2, "lesson", 1))!;
    expect(lessonRow.translationid).toBe(uuidV5(MODULE_ID_NAMESPACE, `dcrs/m2/tr/lessons/${moduleId(2, "lesson", 1)}/lessonname/`));
    const optionRow = rows.find((v) => v.field === "questionoptiontext" && v.subkey === `${moduleId(2, "q", "quiz", 1, 1)}-opt-2`)!;
    expect(optionRow.translationid).toBe(uuidV5(MODULE_ID_NAMESPACE, `dcrs/m2/tr/questions/${moduleId(2, "q", "quiz", 1, 1)}/questionoptiontext/${moduleId(2, "q", "quiz", 1, 1)}-opt-2`));
    const ids = rows.map((v) => v.translationid);
    expect(new Set(ids).size).toBe(ids.length);
    const m1ids = new Set(m1.map((v) => v.translationid));
    expect(rows.filter((v) => m1ids.has(v.translationid)).map((v) => v.tablename).sort()).toEqual(["curriculums", "grades"]);
    // 2 programme rows + level + 2 x (lesson, learning, practice, quiz) + 4 questions x (text, heading) + options (4+4+3+4) ... counted from the rows themselves
    expect(rows.filter((v) => v.tablename === "levels")).toHaveLength(1);
  });

  it("is a pure function of the file: the same file plans to the same ids on any day", () => {
    expect(p2()).toEqual(p2());
    expect(idsOf(p2())).toEqual(idsOf(planContent(laterSample(2), ID, { organisationid: ORG, now: new Date("2031-05-05T00:00:00Z") })));
  });

  it("hides only this module's own lessons the file does not name: all of the other eleven slots, and none of Module 1's", () => {
    const h = hidden(p2());
    expect(h.lessons).toEqual(slotsOf(ID, 2).lessons.slice(2).map((l: Json) => l.id));
    expect(h.lessons).toHaveLength(10);
    expect(h.documents).toEqual(slotsOf(ID, 2).lessons.slice(2).map((l: Json) => l.doc));
    expect(h.lessonlearnings).toHaveLength(10);
    expect(h.lessonpractices).toHaveLength(10);
    expect(h.lessonquizzes).toHaveLength(10);
    for (const id of Object.values(h).flat() as string[]) expect(module1Ids().has(id)).toBe(false);
  });

  it("with a lesson dropped from the file, only that lesson of this module is newly hidden", () => {
    const before = hidden(p2());
    const c = laterSample(2);
    c.lessons.pop(); // the lesson of order 2
    const after = hidden(plan(c));
    const dropped = slotsOf(ID, 2).lessons[1];
    expect(after.lessons.filter((id: string) => !before.lessons.includes(id))).toEqual([dropped.id]);
    expect(after.documents.filter((id: string) => !before.documents.includes(id))).toEqual([dropped.doc]);
    expect(after.lessonlearnings.filter((id: string) => !before.lessonlearnings.includes(id))).toEqual([dropped.learning]);
    expect(after.lessonpractices.filter((id: string) => !before.lessonpractices.includes(id))).toEqual([dropped.practice]);
    expect(after.lessonquizzes.filter((id: string) => !before.lessonquizzes.includes(id))).toEqual([dropped.quiz]);
    // its question ids and join slots go too, and they are its own
    expect(after.questions.filter((id: string) => !before.questions.includes(id))).toEqual([dropped.practiceQuestions[0]]);
    expect(after.lessonpracticequestions.filter((id: string) => !before.lessonpracticequestions.includes(id))).toEqual([dropped.practiceJoins[0]]);
    // lesson 1 is still live
    expect(after.lessons).not.toContain(slotsOf(ID, 2).lessons[0].id);
  });

  it("a question that stays in a lesson keeps its id when a sibling is dropped (ids are roles, not positions in a pool)", () => {
    const full = upserted(p2(), "questions");
    const c = laterSample(2);
    c.lessons.shift(); // drop lesson order 1: lesson 2's question must not move to lesson 1's ids
    const some = upserted(plan(c), "questions");
    expect(some).toEqual([moduleId(2, "q", "practice", 2, 1)]);
    expect(full).toContain(moduleId(2, "q", "practice", 2, 1));
  });

  it("allows what Module 1 cannot: more than seven questions, up to 12 lessons of four practice and four quiz", () => {
    const lessons = Array.from({ length: 12 }, (_, i) => ({
      order: i + 1,
      name: bi(`l${i + 1}`),
      video: { ref: `R${i + 1}`, filename: `dcrs-m2-l${i + 1}.mp4` },
      practice: Array.from({ length: 4 }, (_x, j) => question(`DCRS-M2-L${i + 1}P${j + 1}`, `l${i}p${j}`)),
      quiz: Array.from({ length: 4 }, (_x, j) => question(`DCRS-M2-L${i + 1}Q${j + 1}`, `l${i}q${j}`)),
    }));
    const p = plan(laterSample(2, { lessons }));
    expect(upserted(p, "questions")).toHaveLength(96);
    expect(new Set(upserted(p, "questions")).size).toBe(96);
    expect(hidden(p).lessons).toBeUndefined();
    expect(hidden(p).questions).toBeUndefined();
    expect(upserted(p, "lessons")).toHaveLength(12);
    // Module 1 still allows seven
    const eight = sample();
    eight.lessons[0].practice = Array.from({ length: 4 }, (_, i) => question(`DCRS-M1-P${i + 1}`, `p${i}`));
    eight.lessons[0].quiz = Array.from({ length: 4 }, (_, i) => question(`DCRS-M1-Q${i + 1}`, `q${i}`));
    expect(refusal(eight)).toEqual(["the lessons that name a fixed lesson id have 8 questions between them; the seed has 7 fixed question ids"]);
  });

  it("refuses what a later module cannot hold: a lesson id, an order out of range or repeated, a fifth question", () => {
    const withId = laterSample(2);
    withId.lessons[0].id = ID.lesson1;
    expect(refusal(withId)).toEqual(["lessons[0].id must not be given for module 2: its lessons are identified by their order"]);
    for (const order of [0, 13, 1.5, "1", undefined]) {
      const c = laterSample(2);
      c.lessons[0].order = order;
      expect(refusal(c)).toEqual(["lessons[0].order must be a whole number from 1 to 12 (it is also the lesson's slot in the module)"]);
    }
    const twice = laterSample(2);
    twice.lessons[1].order = 1;
    expect(refusal(twice)).toEqual(["lessons[1].order 1 is used by another lesson"]);
    const five = laterSample(2);
    five.lessons[0].quiz = Array.from({ length: 5 }, (_, i) => question(`DCRS-M2-X${i}`, `x${i}`));
    expect(refusal(five)).toEqual(["lessons[0].quiz names 5 questions; a lesson has room for 4"]);
    // Module 1's lesson 1 still needs its fixed id (a Module 1 lesson with no id is a derived slot, from lesson 2)
    const noId = sample();
    delete noId.lessons[0].id;
    expect(refusal(noId)).toEqual([`lessons[0].order must be a whole number from 2 to 12 for a Module 1 lesson with no id (it is also the lesson's slot; lesson 1 names the fixed id ${ID.lesson1})`]);
    const badId = sample();
    badId.lessons[0].id = "c0000000-0000-4000-8000-0000000000ff";
    expect(refusal(badId)).toEqual(["lessons[0].id is not a DCRS fixed lesson id"]);
    // a file that names Module 1's lesson ids but says it is module 2 is a mismatch
    const mismatch = sample({ module: { number: 2, name: bi("m") } });
    expect(refusal(mismatch)).toEqual(["lessons[0].id must not be given for module 2: its lessons are identified by their order"]);
  });
});

/** Every id a plan writes, in order (a step's id, or the ids a hide names). */
const idsOf = (p: Json): string[] => p.steps.flatMap((s: Json) => (s.kind === "hide" ? s.ids : [s.id]));

describe("the level switch, the points and the lesson slots", () => {
  const level = (levelid: string, over: Json = {}): Json => ({ levelid, levelstatus: 1, isdeleted: 0, points: 100, quiz_points: 20, levelquizrows: 0, ...over });
  const lessonRow = (n: number, over: Json = {}): Json => ({ lessonid: moduleId(2, "lesson", n), lessonname: n === 1 ? "en later one" : "en later two", isdeleted: 0, total_points: 100, passing_points: 60, ...over }); // 60: what a lesson with a quiz and no practice is written with
  const db = (levels: Json[], lessons: Json[] = []): Json => ({ levels, lessons });
  const run = (content: Json, opts: Json = {}): Json => planContent(content, ID, { organisationid: ORG, now: NOW, ...opts });
  const problemsOf = (fn: () => unknown): string[] => {
    try {
      fn();
    } catch (e) {
      expect(e).toBeInstanceOf(ContentRefused);
      return (e as { problems: string[] }).problems;
    }
    throw new Error("expected the plan to be refused");
  };
  const step = (p: Json, table: string): Json => p.steps.find((s: Json) => s.kind === "upsert" && s.table === table);
  const NEW_LEVEL = (n: number) => `module ${n}'s level is not in the database yet; say whether learners see it: --draft (switched off, built but not shown) or --live (switched on)`;
  const NO_DRAFT_1 = "--draft is refused for module 1: it is the delivered module, and a learner already reads it; switch a later module off, not this one";
  const SLOT = (n: number, order: number) =>
    `module ${n}, lesson slot ${order}: the lesson there now (hidden or not) has another English name than the file's; give the new lesson a new order (--rename-lessons renames it in place)`;

  describe("the switch is explicit", () => {
    it("a level that is not in the database is refused without --draft or --live, with the reason, for Module 1 and for a later module", () => {
      expect(problemsOf(() => run(laterSample(2), { existing: db([level(ID.level)]) }))).toEqual([NEW_LEVEL(2)]);
      expect(problemsOf(() => run(laterSample(3), { existing: db([level(ID.level)]) }))).toEqual([NEW_LEVEL(3)]);
      expect(problemsOf(() => run(sample(), { existing: db([]) }))).toEqual([NEW_LEVEL(1)]);
      // either flag names it; and a dry run (nothing known of the database) is not refused for it
      expect(() => run(laterSample(2), { existing: db([level(ID.level)]), levelSwitch: "draft" })).not.toThrow();
      expect(() => run(laterSample(2), { existing: db([level(ID.level)]), levelSwitch: "live" })).not.toThrow();
      expect(() => run(sample(), { existing: db([]), levelSwitch: "live" })).not.toThrow();
      expect(() => run(laterSample(2))).not.toThrow();
    });

    it("an existing level keeps the switch it has when neither flag is given: the run does not write the column", () => {
      for (const status of [0, 1]) {
        const p = run(laterSample(2), { existing: db([level(ID.level), level(moduleId(2, "level"), { levelstatus: status, points: 200 })]) });
        const l = step(p, "levels");
        expect(l.update).toEqual(["levelname", "leveldescription", "levelorder", "points", "isdeleted"]);
        expect(statementOf(l).sql).not.toContain("`levelstatus` = VALUES");
        expect(l.values.levelstatus).toBe(status);
        expect(p.module).toMatchObject({ levelstatus: status, levelIsNew: false });
      }
      // a switch that came back as the text of a number is still that number
      expect(run(laterSample(2), { existing: db([level(ID.level), level(moduleId(2, "level"), { levelstatus: "0", points: 200 })]) }).module.levelstatus).toBe(0);
    });

    it("--draft and --live write the column, and say what they wrote", () => {
      const existing = db([level(ID.level), level(moduleId(2, "level"), { levelstatus: 1, points: 200 })]);
      const draft = run(laterSample(2), { existing, levelSwitch: "draft" });
      const live = run(laterSample(2), { existing: db([level(ID.level), level(moduleId(2, "level"), { levelstatus: 0, points: 200 })]), levelSwitch: "live" });
      expect(step(draft, "levels").update).toEqual(["levelname", "leveldescription", "levelstatus", "levelorder", "points", "isdeleted"]);
      expect(step(draft, "levels").values.levelstatus).toBe(0);
      expect(step(live, "levels").values.levelstatus).toBe(1);
      expect(draft.module).toMatchObject({ levelstatus: 0, levelIsNew: false });
      expect(live.module).toMatchObject({ levelstatus: 1, levelIsNew: false });
      expect(run(laterSample(2), { existing: db([level(ID.level)]), levelSwitch: "draft" }).module).toMatchObject({ levelstatus: 0, levelIsNew: true });
    });

    it("--draft is refused for Module 1, with the reason, whatever the database holds", () => {
      expect(problemsOf(() => run(sample(), { levelSwitch: "draft" }))).toEqual([NO_DRAFT_1]);
      expect(problemsOf(() => run(sample(), { levelSwitch: "draft", existing: db([level(ID.level)]) }))).toEqual([NO_DRAFT_1]);
      expect(problemsOf(() => run(sample(), { levelSwitch: "draft", existing: db([]) }))).toEqual([NO_DRAFT_1]);
      expect(run(sample(), { levelSwitch: "live", existing: db([level(ID.level)]) }).module.levelstatus).toBe(1);
    });
  });

  describe("the points follow central's rule over the live modules", () => {
    it("Module 1 with one lesson: its level is the lesson's total_points (no level quiz, so no quiz points), and the grade is that level's", () => {
      const p = run(sample());
      expect(LESSON_TOTAL_POINTS).toBe(100);
      // quiz_points is written as it always was (the level's own setting); it is just not part of `points` without a level quiz
      expect(step(p, "levels").values).toMatchObject({ points: 100, quiz_points: DEFAULT_QUIZ_POINTS });
      expect(step(p, "levels").update).not.toContain("quiz_points");
      expect(step(p, "grades").values.points).toBe(100);
      expect(step(p, "levels").update).toContain("points");
      expect(step(p, "grades").update).toContain("points");
      expect(p.module).toMatchObject({ levelpoints: 100, gradepoints: 100 });
    });

    it("Module 1 with all four lessons counts each of them", () => {
      const c = sample();
      c.lessons = LESSON_IDS.map((id: string, i: number) => ({
        id,
        order: i + 1,
        name: bi(`lesson ${i + 1}`),
        video: { ref: `REF-${i + 1}`, filename: `dcrs-m1-l${i + 1}.mp4` },
        practice: [question(`DCRS-M1-P${i + 1}`, `p${i + 1}`)],
        quiz: [],
      }));
      const p = run(c);
      expect(p.module).toMatchObject({ levelpoints: 4 * 100, gradepoints: 4 * 100 });
    });

    it("a later module's level counts its lessons, and the grade counts the modules that are switched on", () => {
      const existing = db([level(ID.level)]);
      const live = run(laterSample(2), { existing, levelSwitch: "live" });
      const draft = run(laterSample(2), { existing, levelSwitch: "draft" });
      expect(live.module).toMatchObject({ levelpoints: 200, gradepoints: 300 });
      expect(step(live, "levels").values.points).toBe(200);
      expect(step(live, "grades").values.points).toBe(300);
      // a draft module is in its own level's points but not in the grade's: learners' progress is out of the live modules only
      expect(draft.module).toMatchObject({ levelpoints: 200, gradepoints: 100 });
      expect(step(draft, "levels").values.points).toBe(200);
      expect(step(draft, "grades").values.points).toBe(100);
      expect(step(live, "grades").update).toEqual(["gradename", "points"]);
    });

    it("another module that is switched off or deleted is not in the grade's points, one a person added that is live is", () => {
      const own = level(moduleId(2, "level"), { points: 200 });
      const base = (extra: Json[]) => run(laterSample(2), { existing: db([level(ID.level), own, ...extra]) }).module.gradepoints;
      expect(base([])).toBe(300);
      expect(base([level("x1", { levelstatus: 0, points: 999 })])).toBe(300);
      expect(base([level("x2", { isdeleted: 1, points: 999 })])).toBe(300);
      expect(base([level("x3", { points: 50 })])).toBe(350);
      // Module 1's own level switched off (an admin did it) drops out too
      expect(run(laterSample(2), { existing: db([level(ID.level, { levelstatus: 0 }), own]) }).module.gradepoints).toBe(200);
      // the module's own row in the database is replaced by what this run writes, never added to it
      expect(run(laterSample(2), { existing: db([level(ID.level), level(moduleId(2, "level"), { points: 5000 })]) }).module).toMatchObject({ levelpoints: 200, gradepoints: 300 });
    });

    it("a lesson the file no longer names is not in the level's points; a lesson's own total_points are the database's", () => {
      const c = laterSample(2);
      c.lessons.pop();
      expect(run(c, { existing: db([level(ID.level)]), levelSwitch: "live" }).module).toMatchObject({ levelpoints: 100, gradepoints: 200 });
      const own = level(moduleId(2, "level"), { quiz_points: 50, points: 0 });
      expect(run(laterSample(2), { existing: db([level(ID.level), own], [lessonRow(1, { total_points: 150 })]) }).module.levelpoints).toBe(150 + 100);
    });

    it("quiz_points count only when the level has an active level-quiz row: none, none; one or more, counted; the module's level and the grade's other levels alike", () => {
      // no level-quiz row: the level is worth its lessons, whatever quiz_points says
      const noQuiz = level(moduleId(2, "level"), { quiz_points: 50, points: 0, levelquizrows: 0 });
      expect(run(laterSample(2), { existing: db([level(ID.level), noQuiz]) }).module.levelpoints).toBe(200);
      // an active row: the quiz points are in
      const quiz = level(moduleId(2, "level"), { quiz_points: 50, points: 0, levelquizrows: 1 });
      expect(run(laterSample(2), { existing: db([level(ID.level), quiz]) }).module.levelpoints).toBe(250);
      expect(run(laterSample(2), { existing: db([level(ID.level), level(moduleId(2, "level"), { quiz_points: 50, levelquizrows: "3" })]) }).module.levelpoints).toBe(250);
      // Module 1 with a level quiz: 100 + 20, and the grade follows
      const withQuiz = run(sample(), { existing: db([level(ID.level, { levelquizrows: 2 })], [{ lessonid: ID.lesson1, lessonname: "x", isdeleted: 0, total_points: 100 }]) });
      expect(withQuiz.module).toMatchObject({ levelpoints: 120, gradepoints: 120 });
      expect(step(withQuiz, "levels").values.points).toBe(120);
      // another module's stored points (with its quiz, if it has one) are what the grade adds
      expect(run(laterSample(2), { existing: db([level(ID.level, { points: 120, levelquizrows: 1 }), noQuiz]), levelSwitch: "live" }).module.gradepoints).toBe(120 + 200);
    });

    it("Module 1 over the shape UAT is in (the level at 100 with quiz_points 20 and no level-quiz row, the grade at 100) plans exactly the points it has", () => {
      const existing = db([level(ID.level, { points: 100, quiz_points: 20, levelquizrows: 0 })], [{ lessonid: ID.lesson1, lessonname: "x", isdeleted: 0, total_points: 100 }]);
      const p = run(sample(), { existing });
      expect(p.module).toMatchObject({ levelpoints: 100, gradepoints: 100 });
      expect(step(p, "levels").values.points).toBe(100);
      expect(step(p, "grades").values.points).toBe(100);
    });
  });

  describe("a lesson slot cannot change meaning", () => {
    it("is refused when a lesson of the slot, hidden or not, has another English name, naming the slot and every slot that does", () => {
      const existing = db([level(ID.level), level(moduleId(2, "level"))], [lessonRow(1, { lessonname: "en something else" })]);
      expect(problemsOf(() => run(laterSample(2), { existing }))).toEqual([SLOT(2, 1)]);
      const both = db([level(ID.level), level(moduleId(2, "level"))], [lessonRow(1, { lessonname: "other" }), lessonRow(2, { lessonname: "another" })]);
      expect(problemsOf(() => run(laterSample(2), { existing: both }))).toEqual([SLOT(2, 1), SLOT(2, 2)]);
      // the reason names the slot, never the client's text
      expect(JSON.stringify(problemsOf(() => run(laterSample(2), { existing })))).not.toMatch(/something else|en later/);
    });

    it("a hidden lesson's slot is not free: another lesson cannot take it without --rename-lessons, whether the old lesson is hidden or not", () => {
      const levels = [level(ID.level), level(moduleId(2, "level"))];
      const hiddenOld = db(levels, [lessonRow(1, { lessonname: "en something else", isdeleted: 1 })]);
      expect(problemsOf(() => run(laterSample(2), { existing: hiddenOld }))).toEqual([SLOT(2, 1)]);
      // the same name in a hidden slot is the same lesson coming back: allowed
      expect(() => run(laterSample(2), { existing: db(levels, [lessonRow(1, { isdeleted: 1 })]) })).not.toThrow();
      // with the flag the slot is renamed in place
      expect(() => run(laterSample(2), { existing: hiddenOld, renameLessons: true })).not.toThrow();
    });

    it("passes when the name is unchanged, when the slot is empty, and when nothing is known of the database", () => {
      const levels = [level(ID.level), level(moduleId(2, "level"))];
      expect(() => run(laterSample(2), { existing: db(levels, [lessonRow(1), lessonRow(2)]) })).not.toThrow();
      expect(() => run(laterSample(2), { existing: db(levels, []) })).not.toThrow();
      expect(() => run(laterSample(2))).not.toThrow();
      // a slot the file does not name is not compared (it is hidden, not renamed)
      const c = laterSample(2);
      c.lessons.pop();
      expect(() => run(c, { existing: db(levels, [lessonRow(2, { lessonname: "en something else" })]) })).not.toThrow();
    });

    it("--rename-lessons allows the rename in place, and the lesson then carries the file's name", () => {
      const existing = db([level(ID.level), level(moduleId(2, "level"))], [lessonRow(1, { lessonname: "en something else" })]);
      const p = run(laterSample(2), { existing, renameLessons: true });
      expect(step(p, "lessons").values).toMatchObject({ lessonid: moduleId(2, "lesson", 1), lessonname: "en later one" });
      expect(step(p, "lessons").update).toContain("lessonname");
    });

    it("does not apply to Module 1, whose lessons are identified by their fixed ids", () => {
      const existing = db([level(ID.level)], [{ lessonid: ID.lesson1, lessonname: "something else", isdeleted: 0, total_points: 100 }]);
      expect(() => run(sample(), { existing })).not.toThrow();
    });
  });
});

describe("refusing a content file", () => {
  it("refuses a question with no correct option, and one with two", () => {
    const none = sample();
    none.lessons[0].practice[0].options.forEach((o: Json) => (o.correct = false));
    expect(refusal(none)).toEqual(["lessons[0].practice[0] has 0 correct options; it needs exactly 1"]);
    const two = sample();
    two.lessons[0].quiz[1].options[0].correct = true;
    expect(refusal(two)).toEqual(["lessons[0].quiz[1] has 2 correct options; it needs exactly 1"]);
  });

  it("refuses an id that is not a DCRS fixed lesson id, and a lesson named twice", () => {
    const other = sample();
    other.lessons[0].id = "00000000-0000-4000-8000-000000000001";
    expect(refusal(other)).toEqual(["lessons[0].id is not a DCRS fixed lesson id"]);
    const twice = sample();
    twice.lessons.push({ ...twice.lessons[0], video: { ref: "R", filename: "dcrs-m1-l9.mp4" }, practice: [], quiz: [] });
    expect(refusal(twice)).toEqual(["lessons[1].id is named twice"]);
  });

  it("refuses more questions than the seed has ids for, in a set and in all", () => {
    const five = sample();
    five.lessons[0].practice = Array.from({ length: 5 }, (_, i) => question(`DCRS-M1-P${i + 1}`, `p${i}`));
    expect(refusal(five)).toEqual(["lessons[0].practice names 5 questions; a lesson has room for 4"]);
    const eight = sample();
    eight.lessons[0].practice = Array.from({ length: 4 }, (_, i) => question(`DCRS-M1-P${i + 1}`, `p${i}`));
    eight.lessons[0].quiz = Array.from({ length: 4 }, (_, i) => question(`DCRS-M1-Q${i + 1}`, `q${i}`));
    expect(refusal(eight)).toEqual(["the lessons that name a fixed lesson id have 8 questions between them; the seed has 7 fixed question ids"]);
  });

  it("refuses a question with too few options, a missing language, a bad file key and a repeated identifier", () => {
    const c = sample();
    c.lessons[0].practice[0].options = [{ text: bi("only"), correct: true }];
    c.lessons[0].practice[1].text = { en: "english only" };
    c.lessons[0].video.filename = "../dcrs-m1-l1.mp4";
    c.lessons[0].quiz[0].ident = "DCRS-M1-P1";
    expect(refusal(c)).toEqual([
      "lessons[0].video.filename must be a bare key like dcrs-m1-l1.mp4",
      "lessons[0].practice[0] has 1 options; it needs 2 to 8",
      'lessons[0].practice[1].text needs a non-empty "en" and "km"',
      "lessons[0].quiz[0].ident DCRS-M1-P1 is used twice",
    ]);
    for (const bad of ["a.mp3", "dir/a.mp4", "a b.mp4", ".mp4", "a.mp4.exe", "a.MP4x"]) {
      const f = sample();
      f.lessons[0].video.filename = bad;
      expect(refusal(f)).toEqual(["lessons[0].video.filename must be a bare key like dcrs-m1-l1.mp4"]);
    }
  });

  it("refuses what is not a content file at all", () => {
    expect(refusal(null)).toEqual(["content.json is not an object"]);
    expect(refusal({ programme: bi("p"), module: { number: 1, name: bi("m") }, lessons: [] })).toEqual(["lessons must be a non-empty list"]);
  });
});

describe("statementOf", () => {
  it("builds an upsert that updates only the named columns, and a hide by primary key", () => {
    const p = plan();
    const lesson = statementOf(p.steps.find((s: Json) => s.table === "lessons"));
    expect(lesson.sql).toMatch(/^INSERT INTO `lessons` \(`lessonid`, `levelid`,/);
    expect(lesson.sql).toMatch(/ON DUPLICATE KEY UPDATE `lessonname` = VALUES\(`lessonname`\), `lessondescription` = VALUES\(`lessondescription`\), `lessonorder` = VALUES\(`lessonorder`\), `lessonstatus` = VALUES\(`lessonstatus`\), `isdeleted` = VALUES\(`isdeleted`\)$/);
    expect(lesson.sql.match(/\?/g)).toHaveLength(lesson.params.length);
    const hide = statementOf(p.steps.find((s: Json) => s.kind === "hide" && s.table === "lessons"));
    const rest = EXTRA_LESSONS.map((l) => l.id);
    expect(hide).toEqual({
      sql: `UPDATE \`lessons\` SET \`isdeleted\` = ? WHERE \`lessonid\` IN (${["?", "?", "?", ...rest.map(() => "?")].join(", ")})`,
      params: [1, ID.lesson2, ID.lesson3, ID.lesson4, ...rest],
    });
  });

  it("builds a translation upsert that keeps the row's id and moves lastupdated only when the text or the hash changes", () => {
    const stmt = statementOf(plan().steps.find((s: Json) => s.kind === "translate"));
    expect(stmt.sql).toMatch(/^INSERT INTO `contenttranslations` \(`translationid`, `organisationid`, `tablename`, `rowid`, `field`, `subkey`, `language`, `text`, `sourcehash`, `lastupdated`\) VALUES \(\?, \?, \?, \?, \?, \?, \?, \?, \?, \?\) /);
    // lastupdated is assigned before the text and hash, which MySQL would otherwise have already overwritten when it tests them
    expect(stmt.sql).toMatch(
      /ON DUPLICATE KEY UPDATE `lastupdated` = IF\(BINARY `text` <> BINARY VALUES\(`text`\) OR `sourcehash` <> VALUES\(`sourcehash`\), VALUES\(`lastupdated`\), `lastupdated`\), `text` = VALUES\(`text`\), `sourcehash` = VALUES\(`sourcehash`\)$/,
    );
    expect(stmt.sql).not.toMatch(/`translationid` = VALUES|`organisationid` = VALUES/);
    expect(stmt.sql.match(/\?/g)).toHaveLength(stmt.params.length);
  });
});

// ---- the applier, on an in-memory stand-in for the connection ----------------------------------

type Store = Record<string, Record<string, Json>>;
const fakeConn = (opts: { ignoreUpdates?: boolean; failOnTable?: string; noTranslationsTable?: boolean; selectError?: { match: RegExp; code: string } } = {}) => {
  let store: Store = {};
  let snapshot: Store | null = null;
  const log: string[] = [];
  const clone = (s: Store): Store => JSON.parse(JSON.stringify(s));
  const conn = {
    beginTransaction: jest.fn(async () => {
      snapshot = clone(store);
      log.push("begin");
    }),
    commit: jest.fn(async () => {
      snapshot = null;
      log.push("commit");
    }),
    rollback: jest.fn(async () => {
      if (snapshot) store = snapshot;
      snapshot = null;
      log.push("rollback");
    }),
    execute: jest.fn(async (sql: string, params: unknown[]): Promise<[Json, undefined]> => {
      if (opts.selectError && opts.selectError.match.test(sql)) throw Object.assign(new Error(opts.selectError.code), { code: opts.selectError.code });
      if (/information_schema\.columns/.test(sql)) return [[{ n: opts.noTranslationsTable ? 1 : 2 }] as unknown as Json, undefined];
      if (/^SELECT l\.levelid, l\.levelstatus, l\.isdeleted, l\.points, l\.quiz_points, \(SELECT COUNT\(\*\) FROM `levelquizquestions` q WHERE q\.`levelid` = l\.`levelid` AND q\.`levelquizquestionstatus` = 1\) AS levelquizrows FROM `levels` l WHERE l\.`gradeid` = \?$/.test(sql)) {
        const rows = Object.values(store.levels ?? {}).filter((l: Json) => l.gradeid === params[0]);
        const active = (levelid: string) => Object.values(store.levelquizquestions ?? {}).filter((q: Json) => q.levelid === levelid && Number(q.levelquizquestionstatus) === 1).length;
        return [
          rows.map((l: Json) => ({ levelid: l.levelid, levelstatus: l.levelstatus, isdeleted: l.isdeleted, points: l.points, quiz_points: l.quiz_points, levelquizrows: active(l.levelid) })) as unknown as Json,
          undefined,
        ];
      }
      if (/^SELECT lessonid, lessonname, isdeleted, total_points, passing_points, learning_points, quizzes_points, practices_points, practicecount, quizcount FROM `lessons` WHERE `lessonid` IN \(.*\)$/.test(sql)) {
        const rows = (params as string[]).map((id) => store.lessons?.[id]).filter((l) => l !== undefined);
        const columns = ["lessonid", "lessonname", "isdeleted", "total_points", "passing_points", "learning_points", "quizzes_points", "practices_points", "practicecount", "quizcount"];
        return [rows.map((l: Json) => Object.fromEntries(columns.map((c) => [c, l[c]]))) as unknown as Json, undefined];
      }
      if (/^SELECT questionid, questionidentifier, questionoptions FROM `questions` WHERE `questionid` IN \(.*\)$/.test(sql)) {
        const rows = (params as string[]).map((id) => store.questions?.[id]).filter((q) => q !== undefined);
        return [rows.map((q: Json) => ({ questionid: q.questionid, questionidentifier: q.questionidentifier, questionoptions: q.questionoptions })) as unknown as Json, undefined];
      }
      const joined = /^SELECT DISTINCT questionid FROM `(lessonpracticequestions|lessonquizquestions)` WHERE `(\w+)` = 1 AND `questionid` IN \(.*\)$/.exec(sql);
      if (joined) {
        const status = joined[2];
        const rows = Object.values(store[joined[1]] ?? {}).filter((j: Json) => Number(j[status]) === 1 && (params as string[]).includes(j.questionid));
        return [[...new Set(rows.map((j: Json) => j.questionid))].map((questionid) => ({ questionid })) as unknown as Json, undefined];
      }
      if (/^SELECT curriculumname, curriculumdescription, curriculumstatus, isdeleted FROM curriculums WHERE curriculumid = \?$/.test(sql)) {
        const row = store.curriculums?.[params[0] as string];
        return [(row ? [{ curriculumname: row.curriculumname, curriculumdescription: row.curriculumdescription, curriculumstatus: row.curriculumstatus, isdeleted: row.isdeleted }] : []) as unknown as Json, undefined];
      }
      if (/^SELECT `text` FROM `contenttranslations` WHERE `tablename` = \? AND `rowid` = \? AND `field` = \? AND `subkey` = \? AND `language` = \?$/.test(sql)) {
        const row = store.contenttranslations?.[(params as string[]).join("|")];
        return [(row ? [{ text: row.text }] : []) as unknown as Json, undefined];
      }
      if (/^SELECT gradename, gradedescription, gradestatus, isdeleted FROM grades WHERE gradeid = \?$/.test(sql)) {
        const row = store.grades?.[params[0] as string];
        return [(row ? [{ gradename: row.gradename, gradedescription: row.gradedescription, gradestatus: row.gradestatus, isdeleted: row.isdeleted }] : []) as unknown as Json, undefined];
      }
      if (/^SELECT curriculumname FROM curriculums WHERE curriculumid = \?$/.test(sql)) {
        const row = store.curriculums?.[params[0] as string];
        return [(row ? [{ curriculumname: row.curriculumname }] : []) as unknown as Json, undefined];
      }
      const lang = /^SELECT contentlanguage FROM organisations WHERE organisationid = \?( FOR UPDATE)?$/.exec(sql);
      if (lang) {
        const org = store.organisations?.[params[0] as string];
        return [(org ? [{ contentlanguage: org.contentlanguage }] : []) as unknown as Json, undefined];
      }
      if (/^UPDATE organisations SET contentlanguage = \? WHERE organisationid = \? AND contentlanguage IS NULL$/.test(sql)) {
        const org = store.organisations?.[params[1] as string];
        if (!org || org.contentlanguage !== null || opts.ignoreUpdates) return [{ affectedRows: 0 }, undefined];
        org.contentlanguage = params[0];
        return [{ affectedRows: 1 }, undefined];
      }
      if (/^SELECT COUNT\(\*\) AS n FROM organisations WHERE organisationid = \? AND contentlanguage = \?$/.test(sql)) {
        return [[{ n: String(store.organisations?.[params[0] as string]?.contentlanguage).toLowerCase() === params[1] ? 1 : 0 }] as unknown as Json, undefined];
      }
      const owner = /^SELECT COUNT\(\*\) AS n FROM `(\w+)` WHERE `(\w+)` IN \((.*?)\) AND `organisationid` IS NOT NULL AND `organisationid` <> \?$/.exec(sql);
      if (owner) {
        const ids = params.slice(0, -1) as string[];
        const n = ids.filter((id) => { const o = store[owner[1]]?.[id]?.organisationid; return o !== undefined && o !== null && o !== params[params.length - 1]; }).length;
        return [[{ n }] as unknown as Json, undefined];
      }
      if (/^INSERT INTO `contenttranslations`/.test(sql)) {
        if (opts.failOnTable === "contenttranslations") throw new Error("boom");
        const cols = ["translationid", "organisationid", "tablename", "rowid", "field", "subkey", "language", "text", "sourcehash", "lastupdated"];
        const row: Json = Object.fromEntries(cols.map((c, i) => [c, params[i]]));
        const rows = (store.contenttranslations ??= {});
        const key = [row.tablename, row.rowid, row.field, row.subkey, row.language].join("|");
        const old = rows[key];
        if (!old) {
          rows[key] = row;
          return [{ affectedRows: 1 }, undefined];
        }
        // the statement's own rule: the id and owner stay, text and hash follow, lastupdated moves only when one of them changed
        const changed = old.text !== row.text || old.sourcehash !== row.sourcehash;
        if (changed) Object.assign(old, { text: row.text, sourcehash: row.sourcehash, lastupdated: row.lastupdated });
        return [{ affectedRows: changed ? 2 : 0 }, undefined];
      }
      const tcount = /^SELECT COUNT\(\*\) AS n FROM `contenttranslations` WHERE `tablename` = \?/.exec(sql);
      if (tcount) {
        const [tablename, rowid, field, subkey, language, organisationid, sourcehash, text] = params as string[];
        const r = store.contenttranslations?.[[tablename, rowid, field, subkey, language].join("|")];
        return [[{ n: r && r.organisationid === organisationid && r.sourcehash === sourcehash && r.text === text ? 1 : 0 }] as unknown as Json, undefined];
      }
      const ins = /^INSERT INTO `(\w+)` \((.*?)\) VALUES .* ON DUPLICATE KEY UPDATE (.*)$/.exec(sql);
      if (ins) {
        const [, table, colList, updList] = ins;
        if (opts.failOnTable === table) throw new Error("boom");
        const cols = colList.split(", ").map((c) => c.replace(/`/g, ""));
        const upd = [...updList.matchAll(/`(\w+)` = VALUES/g)].map((m) => m[1]);
        const row: Json = Object.fromEntries(cols.map((c, i) => [c, params[i]]));
        const rows = (store[table] ??= {});
        const old = rows[row[cols[0]]];
        if (!old) {
          rows[row[cols[0]]] = row;
          return [{ affectedRows: 1 }, undefined];
        }
        let changed = false;
        for (const c of upd) if (old[c] !== row[c]) { old[c] = row[c]; changed = true; }
        return [{ affectedRows: changed ? 2 : 0 }, undefined];
      }
      const upd = /^UPDATE `(\w+)` SET (.*) WHERE `(\w+)` IN \((.*)\)$/.exec(sql);
      if (upd) {
        const [, table, setList, pk] = upd;
        const sets = [...setList.matchAll(/`(\w+)` = \?/g)].map((m) => m[1]);
        const ids = params.slice(sets.length) as string[];
        let n = 0;
        for (const id of ids) {
          const row = store[table]?.[id];
          if (!row || opts.ignoreUpdates) continue;
          let changed = false;
          sets.forEach((c, i) => { if (row[c] !== params[i]) { row[c] = params[i]; changed = true; } });
          if (changed) n += 1;
        }
        void pk;
        return [{ affectedRows: n }, undefined];
      }
      const gone = /^SELECT COUNT\(\*\) AS n FROM `(\w+)` WHERE `(\w+)` IN \((.*?)\) AND `isdeleted` <> 0$/.exec(sql);
      if (gone) return [[{ n: (params as string[]).filter((id) => Number(store[gone[1]]?.[id]?.isdeleted) !== 0).length }] as unknown as Json, undefined];
      const cnt = /^SELECT COUNT\(\*\) AS n FROM `(\w+)` WHERE `(\w+)` IN \((.*?)\)((?: AND `\w+` = \?)*)$/.exec(sql);
      if (cnt) {
        const [, table, , marks, conds] = cnt;
        const ids = params.slice(0, marks.split(",").length) as string[];
        const cols = [...conds.matchAll(/`(\w+)` = \?/g)].map((m) => m[1]);
        const vals = params.slice(ids.length);
        const n = ids.filter((id) => { const r = store[table]?.[id]; return r && cols.every((c, i) => r[c] === vals[i]); }).length;
        return [[{ n }] as unknown as Json, undefined];
      }
      throw new Error(`unexpected statement: ${sql}`);
    }),
  };
  return { conn, get store() { return store; }, log };
};

/** What the seed's own placeholder pass leaves behind for the rows the plan updates in place. */
const placeholderRows = (store: Store) => {
  const put = (table: string, row: Json) => ((store[table] ??= {})[row[Object.keys(row)[0]]] = row);
  const s = slotsOf(ID);
  put("organisations", { organisationid: ORG, contentlanguage: null });
  put("curriculums", { curriculumid: ID.curriculum, curriculumname: SEED_PLACEHOLDER.curriculumname, curriculumdescription: SEED_PLACEHOLDER.curriculumdescription, curriculumstatus: 1, isdeleted: 0 });
  put("grades", { gradeid: ID.grade, gradename: SEED_PLACEHOLDER.gradename, gradedescription: SEED_PLACEHOLDER.gradedescription, gradestatus: 1, isdeleted: 0, points: 100 });
  // the seed's own placeholder level: switched on, 100 points, a level quiz of 20
  put("levels", { levelid: ID.level, gradeid: ID.grade, levelname: "placeholder", levelstatus: 1, isdeleted: 0, points: 100, quiz_points: 20 });
  for (const l of s.lessons) {
    put("lessons", { lessonid: l.id, lessonname: "placeholder", lessonorder: l.n, lessonstatus: 1, isdeleted: 0, total_points: 100, passing_points: 80, learning_points: 20, quizzes_points: 40, practices_points: 40, practicecount: 1, quizcount: 1 });
    put("documents", { documentid: l.doc, documentname: "old.mp4", documents3meta: "{}", isdeleted: 0 });
    put("lessonlearnings", { lessonlearningid: l.learning, lessonlearningname: "placeholder", lessonlearningstatus: 1 });
    put("lessonpractices", { lessonpracticeid: l.practice, lessonpracticename: "placeholder", lessonpracticestatus: 1 });
    put("lessonquizzes", { lessonquizid: l.quiz, lessonquizname: "placeholder", lessonquizstatus: 1 });
  }
  // the seed's seven questions as its placeholder pass writes them: its identifier, its own options (the option ids it gives them, which an import writes the same way)
  for (const { questionid, ident, options } of PLACEHOLDER_QUESTIONS) {
    put("questions", {
      questionid,
      questiontext: "placeholder",
      isdeleted: 0,
      questionstatus: 1,
      questionidentifier: ident,
      questionoptions: JSON.stringify(options.map((o: Json, j: number) => ({ questionoptionid: `${questionid}-opt-${j + 1}`, questionoptiontext: o.text, questionoptioniscorrect: o.correct, questionoptionsequence: j + 1 }))),
    });
  }
  for (const id of [ID.pqLesson1, ID.pqLesson2, ID.pqLesson3, ID.pqLesson4]) put("lessonpracticequestions", { lessonpracticequestionid: id, lessonpracticequestionstatus: 1 });
  for (const id of [ID.qqLesson1, ID.qqLesson2Q2, ID.qqLesson2Q3, ID.qqLesson3Q4, ID.qqLesson3Q5, ID.qqLesson3Q6, ID.qqLesson4]) put("lessonquizquestions", { lessonquizquestionid: id, lessonquizquestionstatus: 1 });
};

describe("applying a plan", () => {
  it("counts inserted, updated and hidden rows per table, and a second run changes nothing", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const first = await applyPlan(fake.conn, plan());
    expect(first.tables.organisations).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 0 });
    expect(first.tables.grades).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 0 });
    expect(fake.store.grades[ID.grade]).toMatchObject({ gradename: "en programme", gradedescription: "" });
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumname: "en programme", curriculumdescription: "" });
    expect(fake.store.levels[ID.level]).toMatchObject({ levelname: "en module", levelstatus: 1 });
    expect(first.tables.contenttranslations).toEqual({ inserted: 30, updated: 0, unchanged: 0, hidden: 0 });
    expect(fake.store.organisations[ORG].contentlanguage).toBe("en");
    expect(first.tables.lessons).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 3 });
    expect(first.tables.questions).toEqual({ inserted: 0, updated: 4, unchanged: 0, hidden: 3 });
    // one join row was already there for lesson 1 and one is new; the three that exist for the hidden lessons are hidden
    // (the join-row slots that were never created are not rows, so they are not counted)
    expect(first.tables.lessonpracticequestions).toEqual({ inserted: 1, updated: 1, unchanged: 0, hidden: 3 });
    expect(first.tables.lessonquizquestions).toEqual({ inserted: 1, updated: 1, unchanged: 0, hidden: 6 });
    expect(first.tables.documents).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 3 });
    expect(fake.store.documents[ID.doc1].documentname).toBe("dcrs-m1-l1.mp4");
    expect(fake.store.lessons[ID.lesson3].isdeleted).toBe(1);
    expect(fake.store.questions[ID.q7].isdeleted).toBe(1);
    expect(fake.log[0]).toBe("begin");
    expect(fake.log[fake.log.length - 1]).toBe("commit");
    expect(fake.log.filter((l: string) => l === "rollback")).toEqual([]);

    const second = await applyPlan(fake.conn, plan());
    for (const c of Object.values(second.tables) as Json[]) expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
    expect(second.tables.contenttranslations).toEqual({ inserted: 0, updated: 0, unchanged: 30, hidden: 0 });
    expect(second.tables.organisations).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(formatReport(second)).toMatch(/^ {2}table +inserted updated unchanged hidden\n/);
  });

  it("writes the programme into the curriculum and the grade, a second run changes nothing, and an edited Khmer programme updates both rows and keeps their ids", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const key = `grades|${ID.grade}|gradename||km`;
    const ckey = `curriculums|${ID.curriculum}|curriculumname||km`;
    const first = await applyPlan(fake.conn, plan(sample({ programme: bi("programme") })));
    expect(fake.store.grades[ID.grade]).toMatchObject({ gradename: "en programme", gradedescription: "" });
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumname: "en programme", curriculumdescription: "" });
    expect(fake.store.contenttranslations[key]).toMatchObject({ text: km("programme"), sourcehash: sourceHash("en programme") });
    expect(fake.store.contenttranslations[ckey]).toMatchObject({ text: km("programme"), sourcehash: sourceHash("en programme") });
    expect(first.tables.contenttranslations).toEqual({ inserted: 30, updated: 0, unchanged: 0, hidden: 0 });
    const id = fake.store.contenttranslations[key].translationid;
    const cid = fake.store.contenttranslations[ckey].translationid;

    const second = await applyPlan(fake.conn, plan(sample({ programme: bi("programme") })));
    for (const c of Object.values(second.tables) as Json[]) expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
    expect(second.tables.contenttranslations).toEqual({ inserted: 0, updated: 0, unchanged: 30, hidden: 0 });

    const edited = await applyPlan(fake.conn, plan(sample({ programme: { en: "en programme", km: km("programme edited") } }), new Date("2026-11-01T00:00:00.000Z")));
    expect(edited.tables.contenttranslations).toEqual({ inserted: 0, updated: 2, unchanged: 28, hidden: 0 });
    expect(fake.store.contenttranslations[key]).toMatchObject({ translationid: id, text: km("programme edited"), lastupdated: "2026-11-01 00:00:00.000" });
    expect(fake.store.contenttranslations[ckey]).toMatchObject({ translationid: cid, text: km("programme edited") });
  });

  it("is reversible: naming the hidden lesson again makes it live", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    await applyPlan(fake.conn, plan());
    const c = sample();
    c.lessons.push({ id: ID.lesson2, order: 2, name: bi("two"), video: { ref: "R2", filename: "dcrs-m1-l2.mp4" }, practice: [], quiz: [] });
    await applyPlan(fake.conn, plan(c));
    expect(fake.store.lessons[ID.lesson2]).toMatchObject({ isdeleted: 0, lessonstatus: 1, lessonname: "en two" });
    expect(fake.store.documents[ID.doc2].isdeleted).toBe(0);
  });

  it("a second run with a changed Khmer text updates that row, keeps its id and moves its date; the rest stay as they were", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    await applyPlan(fake.conn, plan());
    const key = `lessons|${ID.lesson1}|lessonname||km`;
    const before = { ...fake.store.contenttranslations[key] };
    const snapshot = JSON.stringify(fake.store.contenttranslations);
    const changed = sample();
    changed.lessons[0].name.km = km("edited lesson");
    const later = new Date("2026-11-01T00:00:00.000Z");
    const run = await applyPlan(fake.conn, plan(changed, later));
    // the lesson's name, and the learning item, practice and quiz that carry it
    expect(run.tables.contenttranslations).toEqual({ inserted: 0, updated: 4, unchanged: 26, hidden: 0 });
    const after = fake.store.contenttranslations[key];
    expect(after).toMatchObject({ translationid: before.translationid, text: km("edited lesson"), sourcehash: before.sourcehash, lastupdated: "2026-11-01 00:00:00.000" });
    expect(before.lastupdated).toBe("2026-10-28 09:30:15.123");
    const others = JSON.parse(snapshot);
    const now = { ...fake.store.contenttranslations };
    for (const k of Object.keys(now).filter((x) => /^lesson(s|learnings|practices|quizzes)\|/.test(x))) {
      delete now[k];
      delete others[k];
    }
    expect(Object.keys(now)).toHaveLength(26);
    expect(now).toEqual(others);
  });

  it("an English edit gives the row a new hash and a later date, and a row an admin saved keeps its own id", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const adminId = "11111111-1111-4111-8111-111111111111";
    fake.store.contenttranslations = {
      [`lessons|${ID.lesson1}|lessonname||km`]: { translationid: adminId, organisationid: ORG, tablename: "lessons", rowid: ID.lesson1, field: "lessonname", subkey: "", language: "km", text: "x", sourcehash: "0".repeat(64), lastupdated: "2020-01-01 00:00:00.000" },
    };
    await applyPlan(fake.conn, plan());
    expect(fake.store.contenttranslations[`lessons|${ID.lesson1}|lessonname||km`]).toMatchObject({ translationid: adminId, text: km("lesson"), sourcehash: sourceHash("en lesson") });
    const edited = sample();
    edited.lessons[0].name.en = "en lesson, reworded";
    const run = await applyPlan(fake.conn, plan(edited, new Date("2026-11-02T00:00:00Z")));
    // the lesson name, the learning item, practice and quiz names that carry it
    expect(run.tables.contenttranslations.updated).toBe(4);
    expect(fake.store.contenttranslations[`lessons|${ID.lesson1}|lessonname||km`].sourcehash).toBe(sourceHash("en lesson, reworded"));
  });

  it("refuses an organisation with another content language, writing nothing", async () => {
    for (const language of ["km", "fr", "KM"]) {
      const fake = fakeConn();
      placeholderRows(fake.store);
      fake.store.organisations[ORG].contentlanguage = language;
      const before = JSON.stringify(fake.store);
      await expect(preflight(fake.conn, plan())).rejects.toThrow(ContentRefused);
      await expect(applyPlan(fake.conn, plan())).rejects.toThrow(/content language is "/);
      expect(JSON.stringify(fake.store)).toBe(before);
      expect(fake.log).toContain("rollback");
    }
    // an organisation already on en (any case) is accepted and left as it is
    const fake = fakeConn();
    placeholderRows(fake.store);
    fake.store.organisations[ORG].contentlanguage = "EN";
    await expect(preflight(fake.conn, plan())).resolves.toBeUndefined();
    await applyPlan(fake.conn, plan());
    expect(fake.store.organisations[ORG].contentlanguage).toBe("EN");
  });

  it("the preflight also refuses a database without the translations migration, and seed rows another organisation owns", async () => {
    const noTable = fakeConn({ noTranslationsTable: true });
    placeholderRows(noTable.store);
    await expect(preflight(noTable.conn, plan())).rejects.toThrow(/run the migrations first/);
    const foreign = fakeConn();
    placeholderRows(foreign.store);
    foreign.store.questions[ID.q2].organisationid = "a0000000-0000-4000-8000-0000000000bb";
    await expect(preflight(foreign.conn, plan())).rejects.toThrow(/1 questions row\(s\) of this seed belong to another organisation/);
    foreign.store.questions[ID.q2].organisationid = ORG;
    foreign.store.curriculums[ID.curriculum].organisationid = null;
    await expect(preflight(foreign.conn, plan())).resolves.toBeUndefined();
  });

  it("rolls the whole run back when a statement fails", async () => {
    const fake = fakeConn({ failOnTable: "questions" });
    placeholderRows(fake.store);
    const before = JSON.stringify(fake.store);
    await expect(applyPlan(fake.conn, plan())).rejects.toThrow("boom");
    expect(JSON.stringify(fake.store)).toBe(before);
    expect(fake.log.filter((l: string) => l === "begin" || l === "commit" || l === "rollback")).toEqual(["begin", "rollback"]);
    // a failing translation write rolls back the organisation's language and every row before it too
    const late = fakeConn({ failOnTable: "contenttranslations" });
    placeholderRows(late.store);
    const untouched = JSON.stringify(late.store);
    await expect(applyPlan(late.conn, plan())).rejects.toThrow("boom");
    expect(JSON.stringify(late.store)).toBe(untouched);
    expect(late.store.organisations[ORG].contentlanguage).toBeNull();
  });

  it("refuses to report success when a translation is not there as the plan wrote it, and rolls back", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const realExecute = fake.conn.execute.getMockImplementation() as (sql: string, params: unknown[]) => Promise<[Json, undefined]>;
    // a store that silently kept an older text (as a unique key held by another row would)
    fake.conn.execute.mockImplementation(async (sql: string, params: unknown[]) => {
      const result = await realExecute(sql, params);
      if (/^INSERT INTO `contenttranslations`/.test(sql) && params[2] === "curriculums") fake.store.contenttranslations[`curriculums|${ID.curriculum}|curriculumname||km`].text = "older";
      return result;
    });
    await expect(applyPlan(fake.conn, plan())).rejects.toThrow(/content check failed: the km translation of curriculums\.curriculumname is not there as the plan wrote it/);
    expect(fake.log[fake.log.length - 1]).toBe("rollback");
  });

  it("refuses to report success when a hide did not take, and rolls back", async () => {
    const fake = fakeConn({ ignoreUpdates: true });
    placeholderRows(fake.store);
    await expect(applyPlan(fake.conn, plan())).rejects.toThrow(/content check failed/);
    expect(fake.log[fake.log.length - 1]).toBe("rollback");
  });
});

/** The plan the seed makes: the database is read first (`readExisting`), so the level's switch and the points follow what is there. */
const planned = async (fake: Json, content: Json, opts: Json = {}, now: Date = NOW): Promise<Json> =>
  planContent(content, ID, { organisationid: ORG, now, ...opts, existing: await readExisting(fake.conn, content, ID, PLACEHOLDER_QUESTIONS) });

describe("applying a module after the first", () => {
  /** A stand-in database that already holds Module 1 (switched on), written by the plan the seed makes. */
  const withModule1 = async (opts: Parameters<typeof fakeConn>[0] = {}) => {
    const fake = fakeConn(opts);
    placeholderRows(fake.store);
    await applyPlan(fake.conn, await planned(fake, sample(), { levelSwitch: "live" }));
    return fake;
  };
  /** Every row whose key is one of Module 1's ids, as the store holds it, for before/after comparisons. */
  const module1Rows = (store: Store): string => {
    const m1 = module1Ids();
    const out: Record<string, Json> = {};
    for (const [table, rows] of Object.entries(store)) {
      if (table === "contenttranslations") {
        for (const [k, row] of Object.entries(rows)) if (m1.has(row.rowid)) out[`${table}|${k}`] = row;
      } else {
        // the grade's points are the programme's total over its live levels, so a run of another module moves them (asserted where it matters)
        for (const [id, row] of Object.entries(rows)) if (m1.has(id)) out[`${table}|${id}`] = table === "grades" ? { ...row, points: "<total>" } : row;
      }
    }
    return JSON.stringify(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  const zero = (r: Json) => {
    for (const c of Object.values(r.tables) as Json[]) expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
  };

  it("Module 1 run again over a database it already wrote (the curriculum already carries the programme name) changes nothing, and leaves the curriculum alone", async () => {
    const fake = await withModule1();
    expect(fake.store.curriculums[ID.curriculum].curriculumname).toBe("en programme");
    const before = JSON.stringify(fake.store);
    const again = await applyPlan(fake.conn, await planned(fake, sample(), {}, new Date("2031-01-01T00:00:00Z")));
    zero(again);
    expect(again.tables.curriculums).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(again.tables.grades).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(again.tables.levels).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(JSON.stringify(fake.store)).toBe(before);
  });

  it("Module 1 does not rename the curriculum from its module title: a database whose curriculum is called the programme keeps that name", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    // the state UAT is in: the curriculum was renamed to the programme by hand, its km row copied from the grade's
    fake.store.curriculums[ID.curriculum].curriculumname = "en programme";
    const key = `curriculums|${ID.curriculum}|curriculumname||km`;
    const handMade = { translationid: "22222222-2222-4222-8222-222222222222", organisationid: ORG, tablename: "curriculums", rowid: ID.curriculum, field: "curriculumname", subkey: "", language: "km", text: km("programme"), sourcehash: sourceHash("en programme"), lastupdated: "2026-10-29 08:00:00.000" };
    fake.store.contenttranslations = { [key]: { ...handMade } };
    const run = await applyPlan(fake.conn, await planned(fake, sample(), {}));
    expect(fake.store.curriculums[ID.curriculum].curriculumname).toBe("en programme");
    expect(fake.store.levels[ID.level].levelname).toBe("en module");
    // the hand-made curriculum row is left exactly as it was: same id, same date
    expect(fake.store.contenttranslations[key]).toEqual(handMade);
    expect(run.tables.curriculums.updated).toBe(1); // only its description is blanked, not its name
    expect(run.tables.contenttranslations.inserted).toBe(29);
  });

  it("writes Module 2 as a new level with its lessons and questions, and leaves every row of Module 1 exactly as it was (but the grade's points)", async () => {
    const fake = await withModule1();
    const before = module1Rows(fake.store);
    expect(before.length).toBeGreaterThan(1000);
    const p = await planned(fake, laterSample(2), { levelSwitch: "live" });
    await expect(preflight(fake.conn, p)).resolves.toBeUndefined();
    const run = await applyPlan(fake.conn, p);
    const level = fake.store.levels[moduleId(2, "level")];
    expect(level).toMatchObject({ levelid: moduleId(2, "level"), gradeid: ID.grade, levelname: "en module 2", levelorder: 2, levelstatus: 1, points: 200 });
    expect(Object.keys(fake.store.levels).sort()).toEqual([ID.level, moduleId(2, "level")].sort());
    expect(Object.keys(fake.store.lessons).filter((id) => !module1Ids().has(id)).sort()).toEqual([moduleId(2, "lesson", 1), moduleId(2, "lesson", 2)].sort());
    expect(fake.store.lessons[moduleId(2, "lesson", 1)]).toMatchObject({ levelid: moduleId(2, "level"), lessonname: "en later one", isdeleted: 0 });
    expect(run.tables.levels).toEqual({ inserted: 1, updated: 0, unchanged: 0, hidden: 0 });
    expect(run.tables.lessons.inserted).toBe(2);
    expect(run.tables.questions.inserted).toBe(4);
    // the programme's rows are the same text, so only the grade's points move (Module 1's 100 plus Module 2's 200); nothing of Module 1 is hidden or changed
    expect(run.tables.curriculums).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(run.tables.grades).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 0 });
    expect(fake.store.grades[ID.grade].points).toBe(300);
    expect(module1Rows(fake.store)).toBe(before);
    expect(fake.store.lessons[ID.lesson1].isdeleted).toBe(0);
    expect(fake.store.lessons[ID.lesson2].isdeleted).toBe(1); // hidden by Module 1's own run, as before, and not touched now
  });

  it("Module 2 run again changes nothing", async () => {
    const fake = await withModule1();
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    const before = JSON.stringify(fake.store);
    const again = await applyPlan(fake.conn, await planned(fake, laterSample(2), {}, new Date("2031-01-01T00:00:00Z")));
    zero(again);
    expect(again.tables.contenttranslations.unchanged).toBe(translations(await planned(fake, laterSample(2), {})).length); // the programme's two rows are kept, so not among them
    expect(JSON.stringify(fake.store)).toBe(before);
    expect(fake.log.filter((l: string) => l === "rollback")).toEqual([]);
    // and again with the switch named: the same as it is
    const named = await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    zero(named);
    expect(JSON.stringify(fake.store)).toBe(before);
  });

  it("--draft writes the level switched off, and --live switches the module on, changing the level row and the grade's points and nothing else", async () => {
    const fake = await withModule1();
    const before = module1Rows(fake.store);
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "draft" }));
    expect(fake.store.levels[moduleId(2, "level")]).toMatchObject({ levelstatus: 0, levelorder: 2, points: 200 });
    expect(fake.store.levels[ID.level].levelstatus).toBe(1);
    expect(fake.store.curriculums[ID.curriculum].curriculumstatus).toBe(1);
    // a draft module does not move the grade's points: learners' progress is out of the live modules only
    expect(fake.store.grades[ID.grade].points).toBe(100);
    const again = await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "draft" }));
    zero(again);
    // a run with no flag leaves it where it is
    const kept = await applyPlan(fake.conn, await planned(fake, laterSample(2), {}));
    zero(kept);
    expect(fake.store.levels[moduleId(2, "level")].levelstatus).toBe(0);
    const on = await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    expect(fake.store.levels[moduleId(2, "level")].levelstatus).toBe(1);
    expect(fake.store.grades[ID.grade].points).toBe(300);
    expect(on.tables.levels).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 0 });
    expect(on.tables.grades).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 0 });
    for (const [table, c] of Object.entries(on.tables) as [string, Json][]) if (table !== "levels" && table !== "grades") expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
    expect(module1Rows(fake.store)).toBe(before);
    // and back to a draft: the grade's points fall by the module's again
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "draft" }));
    expect(fake.store.levels[moduleId(2, "level")].levelstatus).toBe(0);
    expect(fake.store.grades[ID.grade].points).toBe(100);
  });

  it("a draft module leaves a curriculum that is switched off switched off", async () => {
    const fake = await withModule1();
    fake.store.curriculums[ID.curriculum].curriculumstatus = 0;
    fake.store.curriculums[ID.curriculum].isdeleted = 1;
    fake.store.curriculums[ID.curriculum].curriculumdescription = "kept";
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "draft" }));
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumstatus: 0, isdeleted: 1, curriculumdescription: "kept", curriculumname: "en programme" });
  });

  it("a Module 2 file with a lesson dropped hides only that Module 2 lesson, and it comes back when named again", async () => {
    const fake = await withModule1();
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    const before = module1Rows(fake.store);
    const c = laterSample(2);
    c.lessons.pop();
    const run = await applyPlan(fake.conn, await planned(fake, c, {}));
    expect(run.tables.lessons.hidden).toBe(1);
    expect(run.tables.documents.hidden).toBe(1);
    expect(run.tables.questions.hidden).toBe(1);
    expect(fake.store.lessons[moduleId(2, "lesson", 2)].isdeleted).toBe(1);
    expect(fake.store.lessons[moduleId(2, "lesson", 1)].isdeleted).toBe(0);
    expect(fake.store.questions[moduleId(2, "q", "practice", 2, 1)].isdeleted).toBe(1);
    expect(fake.store.questions[moduleId(2, "q", "practice", 1, 1)].isdeleted).toBe(0);
    // the hidden lesson no longer counts in the level's points (one lesson of 100 and the quiz of 20), nor in the grade's
    expect(fake.store.levels[moduleId(2, "level")].points).toBe(100);
    expect(fake.store.grades[ID.grade].points).toBe(200);
    expect(module1Rows(fake.store)).toBe(before);
    await applyPlan(fake.conn, await planned(fake, laterSample(2), {}));
    expect(fake.store.lessons[moduleId(2, "lesson", 2)].isdeleted).toBe(0);
    expect(fake.store.questions[moduleId(2, "q", "practice", 2, 1)].isdeleted).toBe(0);
    expect(fake.store.levels[moduleId(2, "level")].points).toBe(200);
    expect(fake.store.grades[ID.grade].points).toBe(300);
  });

  it("a Module 1 file run after Module 2 hides only Module 1's lessons: Module 2's stay", async () => {
    const fake = await withModule1();
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    const m2 = JSON.stringify(Object.fromEntries(Object.entries(fake.store.lessons).filter(([id]) => !module1Ids().has(id))));
    const c = sample();
    c.lessons[0].quiz = c.lessons[0].quiz.slice(0, 1); // the second quiz question is dropped (a question may not move between sets, so the others stay put)
    await applyPlan(fake.conn, await planned(fake, c, {}));
    expect(JSON.stringify(Object.fromEntries(Object.entries(fake.store.lessons).filter(([id]) => !module1Ids().has(id))))).toBe(m2);
    expect(fake.store.questions[moduleId(2, "q", "practice", 1, 1)].isdeleted).toBe(0);
    expect(fake.store.questions[ID.q4].isdeleted).toBe(1); // Module 1's own question that file no longer uses
  });

  it("a Module 2 file with another programme name leaves the curriculum's and the grade's names and Khmer text as they are, and nothing else of Module 1 changes", async () => {
    const fake = await withModule1();
    const before = JSON.parse(module1Rows(fake.store)) as [string, Json][];
    const p = await planned(fake, laterSample(2, { programme: bi("corrected programme") }), { levelSwitch: "draft" }, new Date("2026-11-03T00:00:00Z"));
    const run = await applyPlan(fake.conn, p);
    expect(fake.store.curriculums[ID.curriculum].curriculumname).toBe("en programme");
    expect(fake.store.grades[ID.grade].gradename).toBe("en programme");
    expect(run.tables.curriculums).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(run.tables.grades).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 }); // a draft module adds nothing to the grade's points
    expect(fake.store.contenttranslations[`curriculums|${ID.curriculum}|curriculumname||km`]).toMatchObject({ text: km("programme"), sourcehash: sourceHash("en programme") });
    expect(p.notices.filter((n: string) => /name is kept/.test(n))).toHaveLength(2);
    const after = JSON.parse(module1Rows(fake.store)) as [string, Json][];
    expect(after).toEqual(before);
    expect(fake.store.grades[ID.grade].points).toBe(100);
  });

  it("is refused when the database has no curriculum or no grade to attach to, naming which, and writes nothing", async () => {
    const bare = fakeConn();
    placeholderRows(bare.store);
    delete bare.store.curriculums;
    delete bare.store.grades;
    const refusalOf = async (conn: Json, content: Json): Promise<string[]> => {
      try {
        await preflight(conn, content);
      } catch (e) {
        expect(e).toBeInstanceOf(ContentRefused);
        return (e as { problems: string[] }).problems;
      }
      throw new Error("expected the preflight to refuse");
    };
    const before = JSON.stringify(bare.store);
    expect(await refusalOf(bare.conn, plan(laterSample(2)))).toEqual([
      "this file is module 2, which attaches to the programme's existing curriculum and grade, and this database has no such row; seed Module 1 first",
    ]);
    // the grade alone missing, the curriculum alone missing
    const noGrade = fakeConn();
    placeholderRows(noGrade.store);
    delete noGrade.store.grades;
    expect(await refusalOf(noGrade.conn, plan(laterSample(3)))).toEqual([
      "this file is module 3, which attaches to the programme's existing grade, and this database has no such row; seed Module 1 first",
    ]);
    const noCurriculum = fakeConn();
    placeholderRows(noCurriculum.store);
    delete noCurriculum.store.curriculums;
    expect(await refusalOf(noCurriculum.conn, plan(laterSample(2)))).toEqual([
      "this file is module 2, which attaches to the programme's existing curriculum, and this database has no such row; seed Module 1 first",
    ]);
    expect(JSON.stringify(bare.store)).toBe(before);
    // Module 1 creates them, so the same database is fine for it
    await expect(preflight(bare.conn, plan())).resolves.toBeUndefined();
    // and a database that has them is fine for Module 2
    const ok = fakeConn();
    placeholderRows(ok.store);
    await expect(preflight(ok.conn, plan(laterSample(2)))).resolves.toBeUndefined();
  });

  it("says by length only what a run does to the curriculum's name", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const length = "en programme".length;
    // the seed's own placeholder name is replaced: "renamed"
    const replaced = await curriculumNameLengths(fake.conn, await planned(fake, sample()));
    expect(replaced).toEqual({ before: [...SEED_PLACEHOLDER.curriculumname].length, after: length, same: false, applied: true });
    expect(formatCurriculumName(replaced)).toBe(`  curriculum name: renamed, ${[...SEED_PLACEHOLDER.curriculumname].length} characters before, ${length} after`);
    // any other stored name is kept, and the line says the file's is not applied
    fake.store.curriculums[ID.curriculum].curriculumname = "old name";
    const kept = await curriculumNameLengths(fake.conn, await planned(fake, sample()));
    expect(kept).toEqual({ before: 8, after: length, same: false, applied: false });
    expect(formatCurriculumName(kept)).toBe(`  curriculum name: kept as stored, 8 characters; the file's name (${length} characters) differs and is not applied (names are changed in the admin)`);
    fake.store.curriculums[ID.curriculum].curriculumname = "en programme";
    expect(formatCurriculumName(await curriculumNameLengths(fake.conn, await planned(fake, sample())))).toBe(`  curriculum name: unchanged, ${length} characters`);
    delete fake.store.curriculums;
    expect(formatCurriculumName(await curriculumNameLengths(fake.conn, await planned(fake, sample())))).toBe(`  curriculum name: new, ${length} characters`);
    // a Khmer-length name is counted in characters, and the text itself is never in the line
    fake.store.curriculums = { [ID.curriculum]: { curriculumid: ID.curriculum, curriculumname: km("programme") } };
    const line = formatCurriculumName(await curriculumNameLengths(fake.conn, await planned(fake, sample())));
    expect(line).not.toMatch(/en programme|\u1780/);
    expect(line).toContain(`${[...km("programme")].length} characters`);
  });

  it("rolls the whole Module 2 run back when a statement fails, Module 1 untouched", async () => {
    const opts: Json = {};
    const fake = await withModule1(opts);
    opts.failOnTable = "lessonquizquestions"; // Module 1 is in; the failure starts now
    const before = JSON.stringify(fake.store);
    await expect(applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }))).rejects.toThrow("boom");
    expect(JSON.stringify(fake.store)).toBe(before);
  });

  it("Module 1 run over a database in the shape UAT is in (the level at 100 points with quiz_points 20 and no level-quiz row, the grade at 100) writes no points at all", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    // the readiness programme as UAT holds it: Module 1 written by the earlier importer (one lesson, the level and the grade at 100 points, a quiz_points of 20, no level-quiz row), switched on
    await applyPlan(fake.conn, plan());
    expect(fake.store.levels[ID.level]).toMatchObject({ points: 100, quiz_points: 20, levelstatus: 1 });
    expect(fake.store.grades[ID.grade].points).toBe(100);
    expect(fake.store.levelquizquestions).toBeUndefined();
    const before = JSON.stringify(fake.store);
    const run = await applyPlan(fake.conn, await planned(fake, sample(), {}, new Date("2031-01-01T00:00:00Z")));
    zero(run);
    expect(run.tables.levels).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(run.tables.grades).toEqual({ inserted: 0, updated: 0, unchanged: 1, hidden: 0 });
    expect(JSON.stringify(fake.store)).toBe(before);
    // and with the switch named
    zero(await applyPlan(fake.conn, await planned(fake, sample(), { levelSwitch: "live" })));
    expect(JSON.stringify(fake.store)).toBe(before);
  });

  it("an active level-quiz row puts quiz_points into the level's points on the next run (and the grade's), an inactive one does not, and removing it takes them out", async () => {
    const fake = await withModule1();
    const put = (status: number) => ((fake.store.levelquizquestions ??= {})["lq-1"] = { levelquizquestionid: "lq-1", levelid: ID.level, questionid: "q", levelquizquestionstatus: status });
    put(0);
    zero(await applyPlan(fake.conn, await planned(fake, sample(), {})));
    expect(fake.store.levels[ID.level].points).toBe(100);
    put(1);
    const run = await applyPlan(fake.conn, await planned(fake, sample(), {}));
    expect(run.tables.levels).toEqual({ inserted: 0, updated: 1, unchanged: 0, hidden: 0 });
    expect(fake.store.levels[ID.level]).toMatchObject({ points: 120, quiz_points: 20 });
    expect(fake.store.grades[ID.grade].points).toBe(120);
    // a Module 2 run takes Module 1's stored 120 into the grade
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    expect(fake.store.grades[ID.grade].points).toBe(120 + 200);
    delete fake.store.levelquizquestions["lq-1"];
    await applyPlan(fake.conn, await planned(fake, sample(), {}));
    expect(fake.store.levels[ID.level].points).toBe(100);
  });

  it("the seed's order refuses a new Module 2 level without --draft or --live, before anything is written, and a Module 2 file naming a switch is written", async () => {
    const fake = await withModule1();
    const before = JSON.stringify(fake.store);
    await expect(planned(fake, laterSample(2), {})).rejects.toThrow(/module 2's level is not in the database yet/);
    expect(JSON.stringify(fake.store)).toBe(before);
    await expect(planned(fake, sample(), { levelSwitch: "draft" })).rejects.toThrow(/--draft is refused for module 1/);
    await expect(applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "draft" }))).resolves.toBeDefined();
  });

  it("a Module 2 lesson slot that would take another name is refused against the database, and --rename-lessons renames it and its Khmer text", async () => {
    const fake = await withModule1();
    await applyPlan(fake.conn, await planned(fake, laterSample(2), { levelSwitch: "live" }));
    const renamed = laterSample(2);
    renamed.lessons[0].name = bi("a different lesson");
    const before = JSON.stringify(fake.store);
    await expect(planned(fake, renamed, {})).rejects.toThrow(/module 2, lesson slot 1: the lesson there now \(hidden or not\) has another English name/);
    expect(JSON.stringify(fake.store)).toBe(before);
    // an unchanged file passes
    zero(await applyPlan(fake.conn, await planned(fake, laterSample(2), {})));
    // hiding the old lesson (dropping it from the file) does not free its slot: a different lesson cannot revive the row, with its ids and its learners' progress
    const dropped = laterSample(2);
    dropped.lessons.shift();
    await applyPlan(fake.conn, await planned(fake, dropped, {}));
    expect(fake.store.lessons[moduleId(2, "lesson", 1)].isdeleted).toBe(1);
    const hiddenRow = JSON.stringify(fake.store.lessons[moduleId(2, "lesson", 1)]);
    const afterHide = JSON.stringify(fake.store);
    await expect(planned(fake, renamed, {})).rejects.toThrow(/module 2, lesson slot 1: the lesson there now \(hidden or not\) has another English name.*give the new lesson a new order \(--rename-lessons renames it in place\)$/);
    expect(JSON.stringify(fake.store)).toBe(afterHide);
    expect(JSON.stringify(fake.store.lessons[moduleId(2, "lesson", 1)])).toBe(hiddenRow);
    // the old lesson named again by its own name comes back
    await applyPlan(fake.conn, await planned(fake, laterSample(2), {}));
    expect(fake.store.lessons[moduleId(2, "lesson", 1)]).toMatchObject({ lessonname: "en later one", isdeleted: 0 });
    // and with the flag, a live slot is renamed in place
    const again = laterSample(2);
    again.lessons[0].name = bi("a third lesson");
    await expect(planned(fake, again, {})).rejects.toThrow(/lesson slot 1/);
    await applyPlan(fake.conn, await planned(fake, again, { renameLessons: true }));
    expect(fake.store.lessons[moduleId(2, "lesson", 1)].lessonname).toBe("en a third lesson");
    expect(fake.store.contenttranslations[`lessons|${moduleId(2, "lesson", 1)}|lessonname||km`]).toMatchObject({ text: km("a third lesson"), sourcehash: sourceHash("en a third lesson") });
  });
});

// ---- the command line ----------------------------------------------------------------------------

describe("the command line", () => {
  const args = (over: Json = {}) => ({ content: null, dryRun: false, draft: false, live: false, renameLessons: false, help: false, ...over });
  it("reads --content, --draft, --live, --rename-lessons and --dry-run, and refuses anything else", () => {
    expect(parseArgs([])).toEqual(args());
    expect(parseArgs(["--content", "/x"])).toEqual(args({ content: "/x" }));
    expect(parseArgs(["--content", "/x", "--dry-run"])).toEqual(args({ content: "/x", dryRun: true }));
    expect(parseArgs(["--content", "/x", "--draft"])).toEqual(args({ content: "/x", draft: true }));
    expect(parseArgs(["--content", "/x", "--live"])).toEqual(args({ content: "/x", live: true }));
    expect(parseArgs(["--live", "--content", "/x", "--rename-lessons"])).toEqual(args({ content: "/x", live: true, renameLessons: true }));
    expect(parseArgs(["--draft", "--content", "/x", "--dry-run"])).toEqual(args({ content: "/x", dryRun: true, draft: true }));
    for (const bad of [["--wat"], ["--content"], ["--content", "--dry-run"], ["--dry-run"], ["--draft"], ["--live"], ["--rename-lessons"], ["--draft", "--dry-run"], ["--live", "--dry-run"]]) {
      expect(() => parseArgs(bad)).toThrow(ContentRefused);
    }
  });

  it("refuses --draft and --live together, with the reason", () => {
    for (const both of [["--content", "/x", "--draft", "--live"], ["--live", "--content", "/x", "--draft"]]) {
      let problems: string[] = [];
      try {
        parseArgs(both);
      } catch (e) {
        problems = (e as { problems: string[] }).problems;
      }
      expect(problems).toEqual(["--draft and --live cannot be used together: a module's level is either switched off or switched on"]);
    }
  });

  it("maps the flags to the plan's level switch", () => {
    expect(levelSwitchOf(args())).toBeNull();
    expect(levelSwitchOf(args({ draft: true }))).toBe("draft");
    expect(levelSwitchOf(args({ live: true }))).toBe("live");
  });

  it("refuses --lang in every form: it is retired", () => {
    for (const bad of [["--lang", "en"], ["--content", "/x", "--lang", "km"], ["--content", "/x", "--lang=both"], ["--content", "/x", "--lang"]]) {
      expect(() => parseArgs(bad)).toThrow(/--lang is retired: the English text is the base text/);
    }
    const err = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = exitSpy();
    try {
      expect(() => prepare(["--content", "/x", "--lang", "km"], ID)).toThrow("exit 1");
      expect(err.mock.calls.pop()?.[0]).toMatch(/^Refusing to run: --lang is retired/);
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
  });

  const withFolder = (files: Record<string, string>, run: (dir: string) => void) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcrs-content-spec-"));
    try {
      for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
      run(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  const exitSpy = () => jest.spyOn(process, "exit").mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);

  it("without --content there is no content and nothing to refuse", () => {
    expect(prepare([], ID)).toEqual({ args: args(), content: null });
  });

  it("loads a good folder, and exits 1 with the reasons for a missing file, bad JSON or a refused file", () => {
    const err = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = exitSpy();
    try {
      withFolder({ "content.json": JSON.stringify(sample()) }, (dir) => {
        expect(prepare(["--content", dir], ID).content).toEqual(sample());
      });
      withFolder({}, (dir) => expect(() => prepare(["--content", dir], ID)).toThrow("exit 1"));
      expect(err.mock.calls.pop()?.[0]).toMatch(/^Refusing to run: cannot read content\.json in the folder \(ENOENT\)\. Nothing was written\.$/);
      withFolder({ "content.json": "{ not json" }, (dir) => expect(() => prepare(["--content", dir], ID)).toThrow("exit 1"));
      expect(err.mock.calls.pop()?.[0]).toMatch(/content\.json is not valid JSON/);
      const bad = sample();
      bad.lessons[0].practice[0].options.forEach((o: Json) => (o.correct = false));
      withFolder({ "content.json": JSON.stringify(bad) }, (dir) => expect(() => prepare(["--content", dir], ID)).toThrow("exit 1"));
      expect(err.mock.calls.pop()?.[0]).toMatch(/lessons\[0\]\.practice\[0\] has 0 correct options/);
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
  });

  it("--help prints the help line, which says what --draft and --live do, and exits 0", () => {
    const out: string[] = [];
    const log = jest.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
    const exit = exitSpy();
    try {
      expect(() => prepare(["--help"], ID)).toThrow("exit 0");
    } finally {
      exit.mockRestore();
      log.mockRestore();
    }
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("usage: seed:dcrs -- --content <dir> [--draft | --live] [--rename-lessons] [--dry-run]");
    expect(out[0]).toContain("--draft writes the module's level switched off, levelstatus 0: built but not shown to learners; --live writes it switched on, levelstatus 1; not both.");
    expect(out[0]).toContain("With neither, a level already in the database keeps its switch and a new level is refused. --draft is refused for module 1.");
    expect(out[0]).toContain("--rename-lessons lets a later module's lesson slot take another name");
    expect(out[0]).toBe(USAGE);
  });

  it("exits 1 with the reason for --draft on a Module 1 file and for --draft with --live, before anything is read from a database", () => {
    const err = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = exitSpy();
    try {
      withFolder({ "content.json": JSON.stringify(sample()) }, (dir) => expect(() => prepare(["--content", dir, "--draft"], ID)).toThrow("exit 1"));
      expect(err.mock.calls.pop()?.[0]).toMatch(/^Refusing to run: --draft is refused for module 1: it is the delivered module, and a learner already reads it; switch a later module off, not this one\. Nothing was written\.$/);
      withFolder({ "content.json": JSON.stringify(laterSample(2)) }, (dir) => expect(() => prepare(["--content", dir, "--draft", "--live"], ID)).toThrow("exit 1"));
      expect(err.mock.calls.pop()?.[0]).toBe("Refusing to run: --draft and --live cannot be used together: a module's level is either switched off or switched on. Nothing was written.");
      // a later module with either flag is fine
      withFolder({ "content.json": JSON.stringify(laterSample(2)) }, (dir) => {
        expect(prepare(["--content", dir, "--draft"], ID).args).toEqual(args({ content: dir, draft: true }));
        expect(prepare(["--content", dir, "--live"], ID).args).toEqual(args({ content: dir, live: true }));
      });
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
  });

  it("refuses a content.json in the old shape, naming the new shape, before anything is written", () => {
    const err = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = exitSpy();
    try {
      const old = { programme: bi("programme"), curriculum: { name: bi("m") }, level: { name: bi("m") }, lessons: sample().lessons };
      withFolder({ "content.json": JSON.stringify(old) }, (dir) => expect(() => prepare(["--content", dir], ID)).toThrow("exit 1"));
      expect(err.mock.calls.pop()?.[0]).toBe(`Refusing to run: ${OLD_SHAPE}. Nothing was written.`);
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
  });

  it("a dry run of a later module says its level's order, the switch the flags ask for and its points, with ids and counts only", () => {
    const out: string[] = [];
    const log = jest.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
    try {
      printDryRun(laterSample(3), ID, { levelSwitch: "draft" });
      printDryRun(laterSample(3), ID, { levelSwitch: "live" });
      printDryRun(laterSample(3), ID);
    } finally {
      log.mockRestore();
    }
    const text = out.join("\n");
    expect(text).toContain("module 3: its level is order 3, switched off (levelstatus 0, --draft): built, not shown to learners");
    expect(text).toContain("module 3: its level is order 3, on (levelstatus 1, --live)");
    expect(text).toContain("module 3: its level is order 3, left as it is if it exists (neither --draft nor --live; a new level would be refused)");
    expect(text).toContain("points: the level 200; the grade 200 counting only this level (a real run adds the other live levels)");
    expect(text).toContain("points: the level 200; the grade 0 counting only this level (a real run adds the other live levels)");
    expect(text).toContain("media: copy synthetic.mp4 to <media folder>/dcrs-m3-l1.mp4");
    expect(text).not.toMatch(/en later|\u1780|c0000000/);
  });

  it("a dry run prints table names and counts only, never the content", () => {
    const out: string[] = [];
    const log = jest.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
    try {
      printDryRun(sample(), ID);
    } finally {
      log.mockRestore();
    }
    const text = out.join("\n");
    expect(text).toMatch(/^DCRS content plan \(dry run, base language en, translations km\): 54 steps, no database used\./);
    expect(text).toContain("translate questions 23");
    expect(text).toContain("this dry run cannot make them");
    expect(text).toContain("made only at the start of the real run, before any content write");
    expect(text).toContain("translate lessons 1");
    expect(text).toContain("translate grades 1");
    expect(text).toContain("upsert questions 1");
    expect(text).toContain("hide   lessons 14"); // the seed's three placeholder lessons and Module 1's eleven derived slots
    expect(text).toContain("module 1: its level is order 1, left as it is if it exists (neither --draft nor --live; a new level would be refused)");
    expect(text).toContain("media: copy lesson_final.mp4 to <media folder>/dcrs-m1-l1.mp4");
    expect(text).not.toMatch(/en p1|\u1780/);
  });
});

// ---- a Module 1 of several lessons, lesson 1 kept as it is -----------------------------------------------------

describe("a Module 1 of several lessons", () => {
  /** Lesson `order` (2 or more) of a Module 1 file: no id, its own idents and video file. */
  const later = (order: number, over: Json = {}): Json => ({
    order,
    name: bi(`lesson ${order}`),
    video: { ref: `REF-${order}`, filename: `dcrs-m1-l${order}.mp4`, source: `M01-L0${order}-MP4.mp4` },
    practice: [question(`DCRS-M1-L${order}-P1`, `l${order}p1`)],
    quiz: [question(`DCRS-M1-L${order}-Q1`, `l${order}q1`, 3, 1)],
    ...over,
  });
  /** Module 1 with `count` lessons; lesson 1 is the fixed one, with its video kept when `keep` is set. */
  const multi = (count = 3, keep = false): Json => {
    const c = sample();
    if (keep) c.lessons[0].video = { ref: "REF-1", keep: true };
    for (let order = 2; order <= count; order++) c.lessons.push(later(order));
    return c;
  };
  const lesson1Slot = slotsOf(ID, 1).lessons[0];
  const lesson1Ids = new Set<string>([lesson1Slot.id, lesson1Slot.doc, lesson1Slot.learning, lesson1Slot.practice, lesson1Slot.quiz, ID.q1, ID.q2, ID.q3, ID.q4, ...lesson1Slot.practiceJoins, ...lesson1Slot.quizJoins]);
  const m1 = (...path: (string | number)[]) => moduleId(1, ...path);
  const stepsFor = (p: Json, ids: Set<string>): Json[] => p.steps.filter((s: Json) => s.kind !== "hide" && ids.has(s.kind === "translate" ? s.values.rowid : s.id));

  it("lesson 1 keeps every fixed id and question id, and lessons 2 on take ids of their own, derived from Module 1's role paths", () => {
    const p = plan(multi(3));
    expect(upserted(p, "lessons")).toEqual([ID.lesson1, m1("lesson", 2), m1("lesson", 3)]);
    expect(upserted(p, "documents")).toEqual([ID.doc1, m1("doc", 2), m1("doc", 3)]);
    expect(upserted(p, "lessonlearnings")).toEqual([ID.learning1, m1("learning", 2), m1("learning", 3)]);
    expect(upserted(p, "lessonpractices")).toEqual([ID.practice1, m1("practice", 2), m1("practice", 3)]);
    expect(upserted(p, "lessonquizzes")).toEqual([ID.quiz1, m1("quiz", 2), m1("quiz", 3)]);
    expect(upserted(p, "questions")).toEqual([ID.q1, ID.q2, ID.q3, ID.q4, m1("q", "practice", 2, 1), m1("q", "quiz", 2, 1), m1("q", "practice", 3, 1), m1("q", "quiz", 3, 1)]);
    expect(upserted(p, "lessonpracticequestions")).toEqual([ID.pqLesson1, "c0000000-0000-4000-8000-000000000032", m1("join", "practice", 2, 1), m1("join", "practice", 3, 1)]);
    expect(upserted(p, "lessonquizquestions")).toEqual([ID.qqLesson1, "c0000000-0000-4000-8000-000000000035", m1("join", "quiz", 2, 1), m1("join", "quiz", 3, 1)]);
    // the derived ids are RFC 4122 version 5, the same role paths a later module uses with its own number, and none is one the seed already holds
    const seeded = new Set(Object.values(ID));
    for (const id of idsOf(p).filter((i) => !lesson1Ids.has(i) && !seeded.has(i) && /^[0-9a-f]{8}-[0-9a-f]{4}-5/.test(i))) expect(seeded.has(id)).toBe(false);
    expect(m1("lesson", 2)).toBe(uuidV5(MODULE_ID_NAMESPACE, "dcrs/m1/lesson/2"));
    expect(m1("lesson", 2)).not.toBe(moduleId(2, "lesson", 2));
    // a later lesson's rows
    const l2 = p.steps.find((s: Json) => s.kind === "upsert" && s.table === "lessons" && s.id === m1("lesson", 2));
    expect(l2.values).toMatchObject({ levelid: ID.level, lessonname: "en lesson 2", lessonorder: 2, lessonstatus: 1, isdeleted: 0, total_points: 100 });
    expect(p.steps.find((s: Json) => s.table === "documents" && s.id === m1("doc", 2)).values.documentname).toBe("dcrs-m1-l2.mp4");
    expect(p.steps.find((s: Json) => s.table === "questions" && s.id === m1("q", "quiz", 2, 1)).values.questionidentifier).toBe("DCRS-M1-L2-Q1");
    // its translation rows keep the Module 1 style of id, and every id is unique
    const tr = translations(p).map((v) => v.translationid);
    expect(new Set(tr).size).toBe(tr.length);
    expect(forRow(p, "lessons", m1("lesson", 2)).map((v) => v.translationid)).toEqual([translationId("lessons", m1("lesson", 2), "lessonname", "", "km")]);
    expect(p.media.map((m: Json) => [m.order, m.filename, m.source, m.keep])).toEqual([
      [1, "dcrs-m1-l1.mp4", "lesson_final.mp4", false],
      [2, "dcrs-m1-l2.mp4", "M01-L02-MP4.mp4", false],
      [3, "dcrs-m1-l3.mp4", "M01-L03-MP4.mp4", false],
    ]);
  });

  it("writes lesson 1 exactly as the one-lesson file did: the same rows, the same values, the same update columns", () => {
    const one = plan(multi(1));
    const six = plan(multi(6));
    expect(stepsFor(six, lesson1Ids)).toEqual(stepsFor(one, lesson1Ids));
    expect(stepsFor(one, lesson1Ids).length).toBeGreaterThan(30);
    // lesson 1 is still named by the fixed lesson id, and the seed's placeholder lessons 2 to 4 stay hidden with their rows, not handed to the new lessons
    expect(hidden(six).lessons).toEqual(expect.arrayContaining([ID.lesson2, ID.lesson3, ID.lesson4]));
    expect(hidden(six).documents).toEqual(expect.arrayContaining([ID.doc2, ID.doc3, ID.doc4]));
    expect(hidden(six).questions).toEqual(expect.arrayContaining([ID.q5, ID.q6, ID.q7]));
    // and a lesson that is written is not also hidden
    const written = new Set(upserted(six, "lessons"));
    for (const id of hidden(six).lessons) expect(written.has(id)).toBe(false);
    expect(written.size).toBe(6);
  });

  it("counts the new lessons into the level and the grade, and leaves the lesson's own points to the database", () => {
    const level = (over: Json = {}) => ({ levelid: ID.level, levelstatus: 1, isdeleted: 0, points: 100, quiz_points: 20, levelquizrows: 0, ...over });
    const lessonRow = (over: Json = {}) => ({ lessonid: ID.lesson1, lessonname: "en lesson", isdeleted: 0, total_points: 100, passing_points: 80, ...over });
    // the shape UAT is in: the level at 100 (quiz_points 20 but no level quiz), the grade at 100
    const before = planContent(multi(1), ID, { organisationid: ORG, now: NOW, existing: { levels: [level()], lessons: [lessonRow()] } });
    expect(before.module).toMatchObject({ levelpoints: 100, gradepoints: 100 });
    const after = planContent(multi(6), ID, { organisationid: ORG, now: NOW, existing: { levels: [level()], lessons: [lessonRow()] } });
    expect(after.module).toMatchObject({ levelpoints: 600, gradepoints: 600, levelstatus: 1, levelIsNew: false });
    // lesson 1's total_points is not written (the update list has no such column), so the lesson keeps what it has
    const l1 = after.steps.find((s: Json) => s.kind === "upsert" && s.table === "lessons" && s.id === ID.lesson1);
    expect(l1.update).not.toContain("total_points");
    // ...and the level counts it as the database has it
    const edited = planContent(multi(6), ID, { organisationid: ORG, now: NOW, existing: { levels: [level()], lessons: [lessonRow({ total_points: 150 })] } });
    expect(edited.module.levelpoints).toBe(650);
    // a level with a level quiz keeps its quiz points on top
    const quizzed = planContent(multi(6), ID, { organisationid: ORG, now: NOW, existing: { levels: [level({ levelquizrows: 1 })], lessons: [lessonRow()] } });
    expect(quizzed.module.levelpoints).toBe(620);
    // a lesson dropped from the file is no longer counted
    const five = multi(6);
    five.lessons.pop();
    expect(planContent(five, ID, { organisationid: ORG, now: NOW, existing: { levels: [level()], lessons: [lessonRow()] } }).module.levelpoints).toBe(500);
  });

  it("a lesson with no practice question gets its practice set written switched off, so the app lists no step it cannot finish; one with no quiz likewise", () => {
    const c = multi(3);
    c.lessons[2].practice = [];
    const p = plan(c);
    const row = (table: string, id: string) => p.steps.find((s: Json) => s.kind === "upsert" && s.table === table && s.id === id);
    expect(row("lessonpractices", m1("practice", 3)).values.lessonpracticestatus).toBe(0);
    expect(row("lessonpractices", m1("practice", 2)).values.lessonpracticestatus).toBe(1);
    expect(row("lessonpractices", m1("practice", 3)).update).toContain("lessonpracticestatus"); // a later file that names a question switches it on
    expect(row("lessons", m1("lesson", 3)).values).toMatchObject({ practicecount: 0, quizcount: 1 });
    expect(row("lessonquizzes", m1("quiz", 3)).values.lessonquizstatus).toBe(1);
    expect(upserted(p, "lessonpracticequestions")).not.toContain(m1("join", "practice", 3, 1));
    expect(upserted(p, "questions")).not.toContain(m1("q", "practice", 3, 1));
    expect(upserted(p, "questions")).toContain(m1("q", "quiz", 3, 1));
    expect(() => validateContent(c, ID)).not.toThrow();
    // and with no quiz question
    const d = multi(3);
    d.lessons[1].quiz = [];
    const q = plan(d);
    expect(q.steps.find((s: Json) => s.table === "lessonquizzes" && s.id === m1("quiz", 2)).values.lessonquizstatus).toBe(0);
    expect(q.steps.find((s: Json) => s.table === "lessonpractices" && s.id === m1("practice", 2)).values.lessonpracticestatus).toBe(1);
  });

  it("the applier writes and verifies a switched-off set beside a switched-on one, switches it on when a question is named, and a second run changes nothing", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const c = multi(3);
    c.lessons[2].practice = [];
    await applyPlan(fake.conn, await planned(fake, c, { levelSwitch: "live" }));
    expect(fake.store.lessonpractices[m1("practice", 3)].lessonpracticestatus).toBe(0);
    expect(fake.store.lessonpractices[m1("practice", 2)].lessonpracticestatus).toBe(1);
    const again = await applyPlan(fake.conn, await planned(fake, c, {}, new Date("2031-01-01T00:00:00Z")));
    for (const t of Object.values(again.tables) as Json[]) expect(t).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
    c.lessons[2].practice = [question("DCRS-M1-L3-P1", "l3p1")];
    await applyPlan(fake.conn, await planned(fake, c));
    expect(fake.store.lessonpractices[m1("practice", 3)].lessonpracticestatus).toBe(1);
  });

  describe("keeping a lesson's video", () => {
    it("writes no documents step for the kept lesson, lists no file to copy, and requires the row to be there", () => {
      const p = plan(multi(3, true));
      expect(upserted(p, "documents")).toEqual([m1("doc", 2), m1("doc", 3)]);
      expect(idsOf(p)).not.toContain(ID.doc1); // not written, and not hidden either
      expect(p.media[0]).toEqual({ lessonid: ID.lesson1, order: 1, ref: "REF-1", keep: true, source: null, filename: null });
      expect(p.requires).toEqual([{ what: "lesson 1's video document", kept: true, table: "documents", pk: "documentid", ids: [ID.doc1] }]);
      // the learning item still points at the document, but a re-run never rewrites that column
      const learning = p.steps.find((s: Json) => s.table === "lessonlearnings" && s.id === ID.learning1);
      expect(learning.values.documentid).toBe(ID.doc1);
      expect(learning.update).not.toContain("documentid");
      // the document is still owner-checked
      expect(p.owned.find((o: Json) => o.table === "documents").ids).toContain(ID.doc1);
    });

    it("everything else of the plan is what it is without the keep", () => {
      const kept = plan(multi(3, true));
      const unkept = plan(multi(3, false));
      const rest = (p: Json) => JSON.stringify(p.steps.filter((s: Json) => !(s.table === "documents" && s.id === ID.doc1)));
      expect(rest(kept)).toBe(rest(unkept));
      expect(unkept.steps.some((s: Json) => s.table === "documents" && s.id === ID.doc1)).toBe(true);
    });

    it("is refused when the video also names a file, a source, or a keep that is not true", () => {
      const withName = multi(1, true);
      withName.lessons[0].video.filename = "dcrs-m1-l1.mp4";
      expect(refusal(withName)).toEqual(["lessons[0].video keeps the lesson's existing video, so it has no filename and no source"]);
      const withSource = multi(1, true);
      withSource.lessons[0].video.source = "x.mp4";
      expect(refusal(withSource)).toEqual(["lessons[0].video keeps the lesson's existing video, so it has no filename and no source"]);
      const no = multi(1, true);
      no.lessons[0].video.keep = false;
      expect(refusal(no)).toEqual(["lessons[0].video.keep must be true when given"]);
      const noRef = multi(1, true);
      delete noRef.lessons[0].video.ref;
      expect(refusal(noRef)).toEqual(["lessons[0].video.ref is missing"]);
    });

    it("the dry run says the video is kept, and lists the other lessons' files to copy", () => {
      const out: string[] = [];
      const log = jest.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
      try {
        printDryRun(multi(3, true), ID);
      } finally {
        log.mockRestore();
      }
      const text = out.join("\n");
      expect(text).toContain("media: lesson 1 keeps its existing video; its document row is not written and no file is copied");
      expect(text).toContain("media: copy M01-L02-MP4.mp4 to <media folder>/dcrs-m1-l2.mp4");
      expect(text).toContain("media: copy M01-L03-MP4.mp4 to <media folder>/dcrs-m1-l3.mp4");
      expect(text).toContain("lessons: 3 written (1, 2, 3); questions: 8 written");
      expect(text).toContain("points: the level 300; the grade 300 counting only this level");
      expect(text).not.toContain("dcrs-m1-l1.mp4");
    });
  });

  describe("on a database that already holds lesson 1 and progress against it", () => {
    /** The seed's placeholder rows, then the one-lesson file written as today, then a real video in lesson 1's document. */
    const withLesson1 = async () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, sample(), { levelSwitch: "live" }));
      fake.store.documents[ID.doc1] = { documentid: ID.doc1, documenttypeid: 2, documentname: "kept-file.mp4", documents3meta: '{"seeded":true,"media":"folder","bytes":1}', isdeleted: 0, documenttags: '["dcrs"]', organisationid: ORG };
      // learners' rows live in tables the import never names
      fake.store.studentlessonsprogress = { s1: { id: "s1", lessonid: ID.lesson1, points: 80 } };
      fake.store.studentprogressquestions = { p1: { id: "p1", questionid: ID.q1, correct: 1 } };
      return fake;
    };
    const rowsOf = (store: Store, table: string, ids: string[]) => JSON.stringify(ids.map((id) => store[table]?.[id]));

    it("leaves lesson 1's document row and the learners' progress exactly as they were, and writes lessons 2 on", async () => {
      const fake = await withLesson1();
      const docBefore = rowsOf(fake.store, "documents", [ID.doc1]);
      const progressBefore = JSON.stringify([fake.store.studentlessonsprogress, fake.store.studentprogressquestions]);
      const content = multi(6, true);
      const p = await planned(fake, content);
      await expect(preflight(fake.conn, p)).resolves.toBeUndefined();
      const run = await applyPlan(fake.conn, p);
      expect(rowsOf(fake.store, "documents", [ID.doc1])).toBe(docBefore);
      expect(JSON.stringify([fake.store.studentlessonsprogress, fake.store.studentprogressquestions])).toBe(progressBefore);
      // the five new lessons, and nothing is rewritten for lesson 1's document
      expect(run.tables.lessons).toMatchObject({ inserted: 5, updated: 0 });
      expect(run.tables.documents).toEqual({ inserted: 5, updated: 0, unchanged: 0, hidden: 0 });
      expect(run.tables.lessonlearnings.inserted).toBe(5);
      expect(run.tables.questions.inserted).toBe(5 * 2);
      // lesson 1's own rows: same ids, same values (the English is the same text, so nothing changes)
      for (const [table, id] of [["lessons", ID.lesson1], ["lessonlearnings", ID.learning1], ["lessonpractices", ID.practice1], ["lessonquizzes", ID.quiz1], ["questions", ID.q1], ["questions", ID.q4]] as const) {
        expect(fake.store[table][id]).toBeDefined();
      }
      // the level and the grade count the six lessons
      expect(fake.store.levels[ID.level].points).toBe(600);
      expect(fake.store.grades[ID.grade].points).toBe(600);
      expect(fake.store.lessons[ID.lesson1].total_points).toBe(100);
      expect(fake.store.lessons[m1("lesson", 6)]).toMatchObject({ lessonorder: 6, isdeleted: 0, levelid: ID.level });
      // the placeholder lessons the seed made are still hidden, their rows untouched by the new lessons
      expect(fake.store.lessons[ID.lesson2].isdeleted).toBe(1);
    });

    it("a second run of the same file changes nothing at all", async () => {
      const fake = await withLesson1();
      await applyPlan(fake.conn, await planned(fake, multi(6, true)));
      const before = JSON.stringify(fake.store);
      const again = await applyPlan(fake.conn, await planned(fake, multi(6, true), {}, new Date("2031-01-01T00:00:00Z")));
      for (const c of Object.values(again.tables) as Json[]) expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
      expect(JSON.stringify(fake.store)).toBe(before);
    });

    it("lesson 1's Khmer text is updated in place (same row, same id), and only the rows whose text changed move", async () => {
      const fake = await withLesson1();
      const key = `lessons|${ID.lesson1}|lessonname||km`;
      const before = JSON.parse(JSON.stringify(fake.store.contenttranslations));
      const edited = multi(2, true);
      edited.lessons[0].name = { en: "en lesson", km: km("lesson edited") };
      await applyPlan(fake.conn, await planned(fake, edited, {}, new Date("2031-01-01T00:00:00Z")));
      expect(fake.store.contenttranslations[key].translationid).toBe(before[key].translationid);
      expect(fake.store.contenttranslations[key].text).toBe(km("lesson edited"));
      expect(fake.store.contenttranslations[key].lastupdated).not.toBe(before[key].lastupdated);
      // the lesson's name also names its learning item, practice and quiz: those four rows move; every other row is byte-for-byte as it was
      const nameRows = new Set([lesson1Slot.id, lesson1Slot.learning, lesson1Slot.practice, lesson1Slot.quiz]);
      let moved = 0;
      for (const [k, row] of Object.entries(before) as [string, Json][]) {
        if (nameRows.has(row.rowid)) moved += 1;
        else expect(fake.store.contenttranslations[k]).toEqual(row);
      }
      expect(moved).toBe(4);
    });

    it("refuses a kept video when the database has no such document row, and writes nothing", async () => {
      const fake = await withLesson1();
      delete fake.store.documents[ID.doc1];
      const p = await planned(fake, multi(2, true));
      await expect(preflight(fake.conn, p)).rejects.toThrow(/lesson 1's video document is kept as it is, and this database has no such document row/);
    });

    it("a lesson slot of Module 1 beyond the first cannot change meaning without --rename-lessons, but lesson 1's text can", async () => {
      const fake = await withLesson1();
      await applyPlan(fake.conn, await planned(fake, multi(3, true)));
      const renamed = multi(3, true);
      renamed.lessons[2].name = bi("another lesson");
      await expect(planned(fake, renamed)).rejects.toThrow(/module 1, lesson slot 3: the lesson there now/);
      const allowed = await planned(fake, renamed, { renameLessons: true });
      expect(allowed.steps.find((s: Json) => s.table === "lessons" && s.id === m1("lesson", 3)).values.lessonname).toBe("en another lesson");
      const retitled = multi(3, true);
      retitled.lessons[0].name = bi("a new title for lesson one");
      await expect(planned(fake, retitled)).resolves.toBeDefined();
    });

    it("dropping a later lesson from the file hides that lesson and its own rows, and no other", async () => {
      const fake = await withLesson1();
      await applyPlan(fake.conn, await planned(fake, multi(3, true)));
      const run = await applyPlan(fake.conn, await planned(fake, multi(2, true)));
      expect(run.tables.lessons.hidden).toBe(1);
      expect(fake.store.lessons[m1("lesson", 3)].isdeleted).toBe(1);
      expect(fake.store.lessons[m1("lesson", 2)].isdeleted).toBe(0);
      expect(fake.store.lessons[ID.lesson1].isdeleted).toBe(0);
      expect(fake.store.questions[m1("q", "quiz", 3, 1)].isdeleted).toBe(1);
      expect(fake.store.questions[m1("q", "quiz", 2, 1)].isdeleted).toBe(0);
      expect(fake.store.levels[ID.level].points).toBe(200);
    });
  });

  describe("a new lesson's pass mark", () => {
    const lessonRow = (p: Json, id: string): Json => p.steps.find((s: Json) => s.kind === "upsert" && s.table === "lessons" && s.id === id);

    it("is 80 when the lesson has a practice and a quiz, 60 when it lacks one of them, 20 when it lacks both; its total stays 100", () => {
      const c = multi(5);
      c.lessons[2].practice = []; // lesson 3: no practice
      c.lessons[3].quiz = []; // lesson 4: no quiz
      c.lessons[4].practice = [];
      c.lessons[4].quiz = []; // lesson 5: neither
      const p = plan(c);
      expect([ID.lesson1, m1("lesson", 2), m1("lesson", 3), m1("lesson", 4), m1("lesson", 5)].map((id) => lessonRow(p, id).values.passing_points)).toEqual([80, 80, 60, 60, 20]);
      for (const id of [ID.lesson1, m1("lesson", 3), m1("lesson", 5)]) {
        expect(lessonRow(p, id).values).toMatchObject({ total_points: 100, learning_points: 20, quizzes_points: 40, practices_points: 40, lessonpasspercentage: 80 });
      }
      // the level and the grade still count 100 for each lesson
      expect(p.module).toMatchObject({ levelpoints: 500, gradepoints: 500 });
      expect([lessonPassingPoints({ practice: [1], quiz: [1] }), lessonPassingPoints({ practice: [], quiz: [1] }), lessonPassingPoints({ practice: [1], quiz: [] }), lessonPassingPoints({ practice: [], quiz: [] })]).toEqual([80, 60, 60, 20]);
    });

    it("is written once: the lesson step does not update the points columns, so a lesson that gains a practice later keeps the 60 it was written with", async () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      const c = multi(3);
      c.lessons[2].practice = [];
      const first = await planned(fake, c, { levelSwitch: "live" });
      for (const column of ["passing_points", "total_points", "learning_points", "quizzes_points", "practices_points"]) expect(lessonRow(first, m1("lesson", 3)).update).not.toContain(column);
      await applyPlan(fake.conn, first);
      expect(fake.store.lessons[m1("lesson", 3)]).toMatchObject({ passing_points: 60, total_points: 100 });
      c.lessons[2].practice = [question("DCRS-M1-L3-P1", "l3p1")];
      const second = await planned(fake, c);
      expect(lessonRow(second, m1("lesson", 3)).values.passing_points).toBe(80); // what the file would write new
      await applyPlan(fake.conn, second);
      expect(fake.store.lessons[m1("lesson", 3)].passing_points).toBe(60); // what the database keeps
    });
  });

  describe("a question that is already in the database keeps its meaning", () => {
    /** A stand-in database that holds Module 1 as `content` wrote it (sample(): practice q1 q2, quiz q3 q4). */
    const holding = async (content: Json = multi(2)) => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, content, { levelSwitch: "live" }));
      return fake;
    };
    const refused = async (fake: Json, content: Json): Promise<string> => {
      try {
        await planned(fake, content);
      } catch (e) {
        expect(e).toBeInstanceOf(ContentRefused);
        return (e as { problems: string[] }).problems.join(" | ");
      }
      throw new Error("expected the plan to be refused");
    };

    it("refuses a question that would move between practice and quiz, naming the lesson, its row and the question", async () => {
      const fake = await holding();
      const c = multi(2);
      // three practice questions and one quiz question: the third practice question takes an id that is a quiz question's
      c.lessons[0].practice.push(question("DCRS-M1-P3", "p3", 4, 2));
      c.lessons[0].quiz = [question("DCRS-M1-Q1", "q1", 4, 2)];
      const message = await refused(fake, c);
      expect(message).toContain("lesson 1 (row 2 of the sheet), practice question 3: the question with this id is a quiz question in the database, and the file puts it in the practice");
      const before = JSON.stringify(fake.store);
      await expect(planned(fake, c)).rejects.toThrow(ContentRefused);
      expect(JSON.stringify(fake.store)).toBe(before); // planning writes nothing
    });

    it("refuses a question whose number of options would change, or whose correct option would move, naming each", async () => {
      const fake = await holding();
      const fewer = multi(2);
      fewer.lessons[0].practice[0] = question("DCRS-M1-P1", "p1", 3, 0);
      expect(await refused(fake, fewer)).toBe(
        "lesson 1 (row 2 of the sheet), practice question 1: it has 4 options in the database and 3 in the file; the number of options of an existing question cannot change",
      );
      const moved = multi(2);
      moved.lessons[0].quiz[0] = question("DCRS-M1-Q1", "q1", 4, 3); // was correct at 2
      expect(await refused(fake, moved)).toBe(
        "lesson 1 (row 2 of the sheet), quiz question 1: the file marks another option correct than the database does; the correct option of an existing question cannot move",
      );
      const both = multi(2);
      both.lessons[0].practice[0] = question("DCRS-M1-P1", "p1", 5, 0);
      both.lessons[0].practice[1] = question("DCRS-M1-P2", "p2", 4, 1);
      expect((await refused(fake, both)).split(" | ")).toHaveLength(2);
    });

    it("accepts a change of text only: the stem, an option's wording, the lesson's titles, Khmer included", async () => {
      const fake = await holding();
      const c = multi(2);
      c.lessons[0].name = bi("a new title");
      c.lessons[0].practice[0].text = { en: "a new stem", km: km("new stem") };
      c.lessons[0].quiz[1].options[0].text = { en: "reworded", km: km("reworded") };
      const p = await planned(fake, c);
      const run = await applyPlan(fake.conn, p);
      expect(run.tables.questions.updated).toBe(2);
      expect(JSON.parse(fake.store.questions[ID.q1].questionoptions)).toHaveLength(4);
      expect(fake.store.questions[ID.q1].questiontext).toBe("a new stem");
    });

    it("applies to a lesson's derived ids as well: a later lesson's existing question cannot change its options either", async () => {
      const fake = await holding(multi(3));
      const c = multi(3);
      c.lessons[1].practice[0] = question("DCRS-M1-L2-P1", "l2p1", 4, 1); // its correct option moves from 0 to 1
      expect(await refused(fake, c)).toBe("lesson 2 (row 3 of the sheet), practice question 1: the file marks another option correct than the database does; the correct option of an existing question cannot move");
      // a derived id is its role, so it never changes set, but a question the lesson did not have is new and free
      const grown = multi(3);
      grown.lessons[1].practice.push(question("DCRS-M1-L2-P2", "l2p2", 6, 5));
      await expect(planned(fake, grown)).resolves.toBeDefined();
    });

    it("leaves a question the database does not hold, a dry run, and a database row whose options cannot be read, to the file", async () => {
      const fresh = fakeConn();
      placeholderRows(fresh.store);
      await expect(planned(fresh, multi(2), { levelSwitch: "live" })).resolves.toBeDefined();
      expect(() => plan(multi(2))).not.toThrow(); // existing = null: nothing to compare
      const fake = await holding();
      fake.store.questions[ID.q1].questionoptions = "not json";
      const c = multi(2);
      c.lessons[0].practice[0] = question("DCRS-M1-P1", "p1", 3, 0);
      await expect(planned(fake, c)).resolves.toBeDefined();
    });
  });

  describe("a database that holds only the seed's placeholder questions", () => {
    /** The database after plain seed:dcrs: the placeholders of the seed and nothing of the file. */
    const seeded = () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      return fake;
    };

    it("takes a file whose lesson 1 has other shapes than the placeholders (3, 3, 2 and 4 options against four of the file's): no refusal", async () => {
      const fake = seeded();
      const p = await planned(fake, multi(2), { levelSwitch: "live" });
      expect(p.module.levelIsNew).toBe(false);
      await applyPlan(fake.conn, p);
      expect(JSON.parse(fake.store.questions[ID.q1].questionoptions)).toHaveLength(4);
      // and the run after it writes nothing
      const again = await applyPlan(fake.conn, await planned(fake, multi(2), {}, new Date("2031-01-01T00:00:00Z")));
      for (const t of Object.values(again.tables) as Json[]) expect(t).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
    });

    it("is refused when the plan is not told which questions are the seed's: the exemption is what lets it through", async () => {
      const fake = seeded();
      const existing = await readExisting(fake.conn, multi(2), ID);
      expect(() => planContent(multi(2), ID, { organisationid: ORG, now: NOW, levelSwitch: "live", existing })).toThrow(/it has 3 options in the database and 4 in the file/);
    });

    it("still refuses a question an import has written: the file's identifier is not the seed's, so a changed shape is refused", async () => {
      const fake = seeded();
      await applyPlan(fake.conn, await planned(fake, multi(2), { levelSwitch: "live" }));
      const fewer = multi(2);
      fewer.lessons[0].practice[0] = question("DCRS-M1-P1", "p1", 3, 0);
      await expect(planned(fake, fewer)).rejects.toThrow(/practice question 1: it has 4 options in the database and 3 in the file/);
    });

    it("does not take an imported question for a placeholder because it kept the seed's identifier: the options must be the seed's too", async () => {
      const fake = seeded();
      await applyPlan(fake.conn, await planned(fake, multi(2), { levelSwitch: "live" }));
      const seededIdent = PLACEHOLDER_QUESTIONS.find((p: Json) => p.questionid === ID.q1).ident;
      fake.store.questions[ID.q1].questionidentifier = seededIdent; // the identifier alone is not enough
      const fewer = multi(2);
      fewer.lessons[0].practice[0] = question("DCRS-M1-P1", "p1", 3, 0);
      await expect(planned(fake, fewer)).rejects.toThrow(/practice question 1: it has 4 options in the database and 3 in the file/);
    });

    it("does not take a placeholder whose options were edited for one: one changed word, a moved tick or a missing option makes it a real question", async () => {
      const options = (id: string): Json[] => JSON.parse(fake.store.questions[id].questionoptions);
      const fake = seeded();
      const text = options(ID.q1);
      text[0].questionoptiontext += "!";
      fake.store.questions[ID.q1].questionoptions = JSON.stringify(text);
      const moved = options(ID.q2);
      moved.forEach((o, j) => (o.questionoptioniscorrect = j === 0));
      fake.store.questions[ID.q2].questionoptions = JSON.stringify(moved);
      fake.store.questions[ID.q3].questionoptions = JSON.stringify(options(ID.q3).slice(0, 1));
      const existing = await readExisting(fake.conn, multi(2), ID, PLACEHOLDER_QUESTIONS);
      expect(existing.questions.filter((q: Json) => [ID.q1, ID.q2, ID.q3].includes(q.questionid)).map((q: Json) => q.placeholder)).toEqual([false, false, false]);
      expect(existing.questions.find((q: Json) => q.questionid === ID.q4).placeholder).toBe(true);
      // q1 and q2 differ in shape from the file, q3 too: each is refused as a real question
      await expect(planned(fake, multi(2), { levelSwitch: "live" })).rejects.toThrow(ContentRefused);
    });

    it("isSeedPlaceholder is exact: identifier, number of options, every option's text and the correct one must all be the seed's", () => {
      const seed = { ident: "DCRS-M1-x", options: [{ text: "a", correct: true }, { text: "b", correct: false }] };
      const stored = (over: Json = {}): Json => ({
        ident: "DCRS-M1-x",
        options: [
          { questionoptiontext: "a", questionoptioniscorrect: true },
          { questionoptiontext: "b", questionoptioniscorrect: false },
        ],
        ...over,
      });
      expect(isSeedPlaceholder(stored(), seed)).toBe(true);
      expect(isSeedPlaceholder(stored({ ident: "DCRS-M1-P1" }), seed)).toBe(false);
      expect(isSeedPlaceholder(stored({ options: stored().options.slice(0, 1) }), seed)).toBe(false);
      expect(isSeedPlaceholder(stored({ options: [...stored().options, { questionoptiontext: "c", questionoptioniscorrect: false }] }), seed)).toBe(false);
      expect(isSeedPlaceholder(stored({ options: [{ questionoptiontext: "a ", questionoptioniscorrect: true }, stored().options[1]] }), seed)).toBe(false);
      expect(isSeedPlaceholder(stored({ options: [{ questionoptiontext: "a", questionoptioniscorrect: false }, { questionoptiontext: "b", questionoptioniscorrect: true }] }), seed)).toBe(false);
      expect(isSeedPlaceholder(stored({ options: null }), seed)).toBe(false);
      expect(isSeedPlaceholder(null, seed)).toBe(false);
      expect(isSeedPlaceholder(stored(), undefined)).toBe(false);
      // a correct flag stored as the strings the app also reads is the same flag
      expect(isSeedPlaceholder(stored({ options: [{ questionoptiontext: "a", questionoptioniscorrect: "true" }, { questionoptiontext: "b", questionoptioniscorrect: "false" }] }), seed)).toBe(true);
    });
  });

  describe("a stored correct flag is read the way the student app reads it", () => {
    it("true, 1, the string true and the string 1 are correct; anything else is not", () => {
      expect([true, 1, "true", "1"].map(asCorrectFlag)).toEqual([true, true, true, true]);
      expect([false, 0, "false", "0", "", null, undefined, "TRUE", 2].map(asCorrectFlag)).toEqual([false, false, false, false, false, false, false, false, false]);
    });

    it("a database whose flags are the strings true and false is not refused for them when the correct option has not moved, and is when it has", async () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, multi(2), { levelSwitch: "live" }));
      for (const id of [ID.q1, ID.q2, ID.q3, ID.q4]) {
        const rows: Json[] = JSON.parse(fake.store.questions[id].questionoptions);
        rows.forEach((o) => (o.questionoptioniscorrect = o.questionoptioniscorrect ? "true" : "false"));
        fake.store.questions[id].questionoptions = JSON.stringify(rows);
      }
      await expect(planned(fake, multi(2))).resolves.toBeDefined();
      const moved = multi(2);
      moved.lessons[0].quiz[0] = question("DCRS-M1-Q1", "q1", 4, 3); // was correct at 2
      await expect(planned(fake, moved)).rejects.toThrow(/quiz question 1: the file marks another option correct than the database does/);
    });
  });

  describe("an existing lesson's pass mark and what the file leaves it to reach", () => {
    const holding = async (content: Json = multi(2)) => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, content, { levelSwitch: "live" }));
      return fake;
    };
    const refusedWith = async (fake: Json, content: Json): Promise<string[]> => {
      const before = JSON.stringify(fake.store);
      try {
        await planned(fake, content);
      } catch (e) {
        expect(e).toBeInstanceOf(ContentRefused);
        expect(JSON.stringify(fake.store)).toBe(before); // nothing was written
        return (e as { problems: string[] }).problems;
      }
      throw new Error("expected the plan to be refused");
    };

    it("refuses a file that takes the practice away from a lesson whose pass mark is 80, naming the lesson and row, the pass mark and what is reachable", async () => {
      const fake = await holding();
      const c = multi(2);
      c.lessons[1].practice = [];
      expect(await refusedWith(fake, c)).toEqual([
        "lesson 2 (row 3 of the sheet): the lesson in the database has a stored pass mark of 80, and with the sets this file gives it a learner can reach 60; it could never be completed (keep the set, or lower the lesson's pass mark in the database first)",
      ]);
    });

    it("also for lesson 1 (the quiz taken away, or both sets), and says each lesson that would be stuck", async () => {
      const fake = await holding();
      const c = multi(2);
      c.lessons[0].quiz = [];
      c.lessons[1].practice = [];
      c.lessons[1].quiz = [];
      const problems = await refusedWith(fake, c);
      expect(problems).toHaveLength(2);
      expect(problems[0]).toContain("lesson 1 (row 2 of the sheet): the lesson in the database has a stored pass mark of 80, and with the sets this file gives it a learner can reach 60");
      expect(problems[1]).toContain("lesson 2 (row 3 of the sheet): the lesson in the database has a stored pass mark of 80, and with the sets this file gives it a learner can reach 20");
    });

    it("accepts a lesson whose pass mark was written lower (a lesson written without a practice has 60)", async () => {
      const c = multi(3);
      c.lessons[2].practice = [];
      const fake = await holding(c);
      expect(fake.store.lessons[moduleId(1, "lesson", 3)].passing_points).toBe(60);
      await expect(planned(fake, c)).resolves.toBeDefined();
      // and 60 against a file that also takes its quiz away is refused: 20 is reachable
      c.lessons[2].quiz = [];
      expect((await refusedWith(fake, c))[0]).toContain("lesson 3 (row 4 of the sheet): the lesson in the database has a stored pass mark of 60, and with the sets this file gives it a learner can reach 20");
    });

    it("reads a stored pass mark of 0 or NULL as the app does: 80% of the total, rounded up; and no mark at all is left alone", async () => {
      const mark = (row: Json) => storedPassMark(row);
      expect([mark({ passing_points: 0, total_points: 100 }), mark({ passing_points: null, total_points: 100 }), mark({ passing_points: "0", total_points: 70 }), mark({ passing_points: 55, total_points: 100 })]).toEqual([80, 80, 56, 55]);
      expect(mark({ passing_points: 0, total_points: 0 })).toBe(Number.POSITIVE_INFINITY);
      expect(mark({})).toBe(Number.POSITIVE_INFINITY);
      const fake = await holding();
      const c = multi(2);
      c.lessons[1].practice = [];
      for (const passing_points of [0, null]) {
        fake.store.lessons[moduleId(1, "lesson", 2)].passing_points = passing_points;
        expect((await refusedWith(fake, c))[0]).toBe(
          "lesson 2 (row 3 of the sheet): the lesson in the database has no stored pass mark, so the app's 80% of its 100 points, 80, and with the sets this file gives it a learner can reach 60; it could never be completed (keep the set, or lower the lesson's pass mark in the database first)",
        );
      }
      // a total of 70 makes the app's mark 56, which 60 reaches
      fake.store.lessons[moduleId(1, "lesson", 2)].total_points = 70;
      await expect(planned(fake, c)).resolves.toBeDefined();
      // no pass mark and no total: nothing the app can use, and nothing this file changed
      fake.store.lessons[moduleId(1, "lesson", 2)].total_points = 0;
      await expect(planned(fake, c)).resolves.toBeDefined();
    });

    it("counts the points the lesson itself holds, not only the usual 20, 40 and 40", async () => {
      const fake = await holding();
      const c = multi(2);
      c.lessons[1].practice = [];
      fake.store.lessons[moduleId(1, "lesson", 2)].passing_points = 70;
      fake.store.lessons[moduleId(1, "lesson", 2)].practices_points = 10; // 20 + 40 + (no practice) = 60 < 70
      expect((await refusedWith(fake, c))[0]).toContain("a stored pass mark of 70, and with the sets this file gives it a learner can reach 60");
      fake.store.lessons[moduleId(1, "lesson", 2)].quizzes_points = 50; // 20 + 50 = 70
      await expect(planned(fake, c)).resolves.toBeDefined();
    });

    it("leaves a lesson new to the database to the new-lesson rule, and a dry run (no rows) to the real run", async () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      const c = multi(3);
      c.lessons[2].practice = [];
      await expect(planned(fake, c, { levelSwitch: "live" })).resolves.toBeDefined();
      expect(() => plan(c)).not.toThrow();
    });
  });

  describe("a lesson that gains a set", () => {
    const holdingWithoutPractice = async () => {
      const c = multi(3);
      c.lessons[2].practice = [];
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, c, { levelSwitch: "live" }));
      return { fake, c };
    };

    it("is named in a notice, once, and is not refused: its pass mark and counts stay as they are", async () => {
      const { fake, c } = await holdingWithoutPractice();
      expect(fake.store.lessons[moduleId(1, "lesson", 3)]).toMatchObject({ passing_points: 60, practicecount: 0, quizcount: 1 });
      c.lessons[2].practice = [question("DCRS-M1-L3-P1", "l3p1")];
      const p = await planned(fake, c);
      expect(p.notices).toEqual(["lesson 3 (row 4 of the sheet) gains a practice: its pass mark (60) and its practice and quiz counts stay as the database has them; this import does not rewrite them"]);
      await applyPlan(fake.conn, p);
      expect(fake.store.lessons[moduleId(1, "lesson", 3)]).toMatchObject({ passing_points: 60, practicecount: 0 });
    });

    it("names a quiz too, and both when it gains both", async () => {
      const c = multi(3);
      c.lessons[2].practice = [];
      c.lessons[2].quiz = [];
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, c, { levelSwitch: "live" }));
      expect(fake.store.lessons[moduleId(1, "lesson", 3)]).toMatchObject({ passing_points: 20, practicecount: 0, quizcount: 0 });
      const grown = multi(3);
      expect((await planned(fake, grown)).notices).toEqual(["lesson 3 (row 4 of the sheet) gains a practice and a quiz: its pass mark (20) and its practice and quiz counts stay as the database has them; this import does not rewrite them"]);
    });

    it("says nothing when no lesson gains a set, on a first run, and on a dry run", async () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      expect((await planned(fake, multi(3), { levelSwitch: "live" })).notices).toEqual([]);
      await applyPlan(fake.conn, await planned(fake, multi(3)));
      expect((await planned(fake, multi(3))).notices).toEqual([]);
      expect(plan(multi(3)).notices).toEqual([]);
    });

    it("printNotices prints each as a line starting notice:", () => {
      const out: string[] = [];
      const log = jest.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
      try {
        printNotices({ notices: ["one", "two"] });
        printNotices({});
      } finally {
        log.mockRestore();
      }
      expect(out).toEqual(["notice: one", "notice: two"]);
    });
  });

  describe("a kept video's document row", () => {
    it("is refused when it is marked deleted, writes nothing, and is accepted when it is live", async () => {
      const fake = fakeConn();
      placeholderRows(fake.store);
      await applyPlan(fake.conn, await planned(fake, sample(), { levelSwitch: "live" }));
      const p = await planned(fake, multi(2, true));
      await expect(preflight(fake.conn, p)).resolves.toBeUndefined();
      fake.store.documents[ID.doc1].isdeleted = 1;
      await expect(preflight(fake.conn, p)).rejects.toThrow(/lesson 1's video document is kept as it is, and that document row is marked deleted \(isdeleted 1\); a kept video is never un-deleted by this import/);
      const before = JSON.stringify(fake.store);
      await expect(preflight(fake.conn, p)).rejects.toThrow(ContentRefused);
      expect(JSON.stringify(fake.store)).toBe(before);
    });
  });

  describe("what a Module 1 file may not hold", () => {
    it("refuses an order that is not a slot: lesson 1 without its id, 0, 13, a fraction, a repeat, or a fixed lesson sharing an order", () => {
      const noId = multi(2);
      delete noId.lessons[0].id;
      expect(refusal(noId)).toEqual([`lessons[0].order must be a whole number from 2 to 12 for a Module 1 lesson with no id (it is also the lesson's slot; lesson 1 names the fixed id ${ID.lesson1})`]);
      for (const order of [0, 13, 1.5, "2", undefined, 1]) {
        const c = multi(2);
        c.lessons[1].order = order;
        expect(refusal(c)).toHaveLength(1);
        expect(refusal(c)[0]).toMatch(/^lessons\[1\]\.order must be a whole number from 2 to 12 for a Module 1 lesson with no id/);
      }
      const twice = multi(3);
      twice.lessons[2].order = 2;
      expect(refusal(twice)).toEqual(["lessons[2].order 2 is used by another lesson"]);
      const clash = multi(2);
      clash.lessons.push({ ...later(3), id: ID.lesson2, order: 2 });
      expect(refusal(clash)).toEqual(["lessons[2].order 2 is used by another lesson"]);
    });

    it("refuses a fifth question in a later lesson, and counts the seven fixed question ids over the fixed lessons only", () => {
      const five = multi(2);
      five.lessons[1].quiz = Array.from({ length: 5 }, (_, i) => question(`DCRS-M1-L2-X${i}`, `x${i}`));
      expect(refusal(five)).toEqual(["lessons[1].quiz names 5 questions; a lesson has room for 4"]);
      // eight questions in lessons 2 on are fine (their ids are their own); lesson 1 alone is still held to the seven
      const many = multi(3);
      many.lessons[1].practice = Array.from({ length: 4 }, (_, i) => question(`DCRS-M1-L2-P${i + 1}`, `m${i}`));
      many.lessons[1].quiz = Array.from({ length: 4 }, (_, i) => question(`DCRS-M1-L2-Q${i + 1}`, `n${i}`));
      expect(() => validateContent(many, ID)).not.toThrow();
      expect(upserted(plan(many), "questions")).toHaveLength(4 + 8 + 2);
    });

    it("refuses a repeated video file name or question identifier across lessons", () => {
      const sameFile = multi(3);
      sameFile.lessons[2].video.filename = "dcrs-m1-l2.mp4";
      expect(refusal(sameFile)).toEqual(["lessons[2].video.filename is used by another lesson"]);
      const sameIdent = multi(3);
      sameIdent.lessons[2].practice[0].ident = "DCRS-M1-L2-P1";
      expect(refusal(sameIdent)).toEqual(["lessons[2].practice[0].ident DCRS-M1-L2-P1 is used twice"]);
    });
  });
});

describe("a question's audio", () => {
  const withAudio = (number = 2): Json => {
    const c = laterSample(number);
    c.lessons[0].practice[0].audio = { source: "/media/Module 2/L01/M02_L01_P1_Voice_Enhanced.m4a" };
    c.lessons[0].quiz[0].audio = { source: "/media/Module 2/L01/M02_L01_Q1.m4a" };
    return c;
  };
  const questionStep = (p: Json, id: string) => p.steps.find((s: Json) => s.table === "questions" && s.id === id);

  it("writes the recording as the question's heading file (a FileMeta of type audio) and lists the copy to make", () => {
    const p = planContent(withAudio(), ID, { organisationid: ORG, now: NOW });
    const p1 = questionStep(p, moduleId(2, "q", "practice", 1, 1));
    expect(JSON.parse(p1.values.questionheading)).toEqual({
      headingtext: p1.values.questiontext,
      headingfile: { filetype: 1, filename: "dcrs-m2-l1-p1.m4a", fileext: "m4a" },
    });
    expect(JSON.parse(questionStep(p, moduleId(2, "q", "quiz", 1, 1)).values.questionheading).headingfile).toEqual({ filetype: 1, filename: "dcrs-m2-l1-q1.m4a", fileext: "m4a" });
    expect(p.media.filter((m: Json) => m.audio)).toEqual([
      { lessonid: moduleId(2, "lesson", 1), order: 1, ref: "DCRS-M2-P1", keep: false, audio: true, source: "/media/Module 2/L01/M02_L01_P1_Voice_Enhanced.m4a", filename: "dcrs-m2-l1-p1.m4a" },
      { lessonid: moduleId(2, "lesson", 1), order: 1, ref: "DCRS-M2-Q1", keep: false, audio: true, source: "/media/Module 2/L01/M02_L01_Q1.m4a", filename: "dcrs-m2-l1-q1.m4a" },
    ]);
    // the heading is part of what a re-run updates, and no documents row is written for a recording
    expect(p1.update).toContain("questionheading");
    expect(p.steps.filter((s: Json) => s.kind === "upsert" && s.table === "documents")).toHaveLength(2);
  });

  it("leaves headingfile null for a question with no recording, and the video media entries as they were", () => {
    const p = planContent(withAudio(), ID, { organisationid: ORG, now: NOW });
    expect(JSON.parse(questionStep(p, moduleId(2, "q", "practice", 1, 2)).values.questionheading).headingfile).toBeNull();
    expect(p.media.filter((m: Json) => !m.audio)).toEqual([
      { lessonid: moduleId(2, "lesson", 1), order: 1, ref: "REF-L1", keep: false, source: "synthetic.mp4", filename: "dcrs-m2-l1.mp4" },
      { lessonid: moduleId(2, "lesson", 2), order: 2, ref: "REF-L2", keep: false, source: null, filename: "dcrs-m2-l2.mp4" },
    ]);
    expect(planContent(laterSample(2), ID, { organisationid: ORG, now: NOW }).media.some((m: Json) => m.audio)).toBe(false);
  });

  it("prints the copy exactly like a video's in a dry run", () => {
    const out: string[] = [];
    const log = jest.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
    try {
      printDryRun(withAudio(3), ID, { levelSwitch: "draft" });
    } finally {
      log.mockRestore();
    }
    expect(out).toContain("  media: copy /media/Module 2/L01/M02_L01_P1_Voice_Enhanced.m4a to <media folder>/dcrs-m3-l1-p1.m4a");
    expect(out).toContain("  media: copy synthetic.mp4 to <media folder>/dcrs-m3-l1.mp4");
  });

  it("refuses an audio source that is not the absolute path of a plain .m4a file, or has anything beside its source", () => {
    const bad = (source: unknown) => {
      const c = withAudio();
      c.lessons[0].practice[0].audio = { source };
      return refusal(c);
    };
    const expected = ['lessons[0].practice[0].audio.source must be the absolute path of a plain .m4a file (letters, digits, dots, dashes and underscores in the file name; no "..")'];
    for (const source of ["/media/evil.m4a.sh", "/media/evil.mp4", "/media/x.m4a/", "relative/M02_L01_P1.m4a", "M02_L01_P1.m4a", "/media/../M02_L01_P1.m4a", "/media/a\nb/x.m4a", "/media/sp ace.m4a", 5, ""]) {
      expect(bad(source)).toEqual(expected);
    }
    expect(() => validateContent((() => { const c = withAudio(); c.lessons[0].practice[0].audio = { source: "/media/Module 2/M02_L01_P1.M4A" }; return c; })(), ID)).not.toThrow();
    const extra = withAudio();
    extra.lessons[0].practice[0].audio = { source: "/media/x.m4a", filename: "other.m4a" };
    expect(refusal(extra)).toEqual(['lessons[0].practice[0].audio must be { "source": "<absolute path of the .m4a file>" } with an optional "sha256", and nothing else']);
    const notObject = withAudio();
    notObject.lessons[0].practice[0].audio = "/media/x.m4a";
    expect(refusal(notObject)).toEqual(['lessons[0].practice[0].audio must be { "source": "<absolute path of the .m4a file>" } with an optional "sha256", and nothing else']);
  });

  describe("a content fingerprint and an answer's own recording", () => {
    const HEX_B = "0123456789abcdef".repeat(4);
    const HEX_P = "fedcba9876543210".repeat(4);
    const withOption = (): Json => {
      const c = laterSample(2);
      c.lessons[0].practice[0].audio = { source: "/media/Module 2/L01/M02_L01_P1_Question.m4a", sha256: HEX_P };
      c.lessons[0].practice[0].options[1].audio = { source: "/media/Module 2/L01/M02_L01_P1_Choice_B.m4a", sha256: HEX_B };
      return c;
    };
    const optionsOf = (p: Json, id: string): Json[] => JSON.parse(questionStep(p, id).values.questionoptions);

    it("names a question's copy with no sha256 exactly as before, and with one by its first 8 hex characters", () => {
      const plain = planContent(withAudio(), ID, { organisationid: ORG, now: NOW });
      expect(JSON.parse(questionStep(plain, moduleId(2, "q", "practice", 1, 1)).values.questionheading).headingfile.filename).toBe("dcrs-m2-l1-p1.m4a");
      const p = planContent(withOption(), ID, { organisationid: ORG, now: NOW });
      expect(JSON.parse(questionStep(p, moduleId(2, "q", "practice", 1, 1)).values.questionheading).headingfile).toEqual({ filetype: 1, filename: "dcrs-m2-l1-p1-fedcba98.m4a", fileext: "m4a" });
    });

    it("writes an option's recording as that option's questionoptionfile, changes nothing else in the options, and lists the copy after its question's", () => {
      const base = planContent(laterSample(2), ID, { organisationid: ORG, now: NOW });
      const p = planContent(withOption(), ID, { organisationid: ORG, now: NOW });
      const id = moduleId(2, "q", "practice", 1, 1);
      const after = optionsOf(p, id);
      const before = optionsOf(base, id);
      expect(after[1].questionoptionfile).toEqual({ filetype: 1, filename: "dcrs-m2-l1-p1-b-01234567.m4a", fileext: "m4a" });
      expect(after.filter((_, i) => i !== 1).map((o) => o.questionoptionfile)).toEqual(after.filter((_, i) => i !== 1).map(() => null));
      expect(after.map((o) => ({ ...o, questionoptionfile: null }))).toEqual(before.map((o) => ({ ...o, questionoptionfile: null })));
      expect(after[1].questionoptionistext).toBe(true);
      expect(after[1].questionoptionisstaticfile).toBe(false);
      expect(after[1].questionoptionid).toBe(`${id}-opt-2`);
      expect(p.media.filter((m: Json) => m.audio)).toEqual([
        { lessonid: moduleId(2, "lesson", 1), order: 1, ref: "DCRS-M2-P1", keep: false, audio: true, source: "/media/Module 2/L01/M02_L01_P1_Question.m4a", filename: "dcrs-m2-l1-p1-fedcba98.m4a" },
        { lessonid: moduleId(2, "lesson", 1), order: 1, ref: "DCRS-M2-P1 option B", keep: false, audio: true, source: "/media/Module 2/L01/M02_L01_P1_Choice_B.m4a", filename: "dcrs-m2-l1-p1-b-01234567.m4a" },
      ]);
    });

    it("names an option's copy without a sha256 dcrs-m<m>-l<l>-<p|q><k>-<letter>.m4a", () => {
      const c = laterSample(2);
      c.lessons[0].quiz[0].options[2].audio = { source: "/media/x/M02_L01_Q1_C.m4a" };
      const p = planContent(c, ID, { organisationid: ORG, now: NOW });
      expect(optionsOf(p, moduleId(2, "q", "quiz", 1, 1))[2].questionoptionfile.filename).toBe("dcrs-m2-l1-q1-c.m4a");
    });

    it("refuses an option audio with an extra key, a relative or parent-walking source, or a sha256 that is not 64 lowercase hex", () => {
      const at = "lessons[0].practice[0].options[1].audio";
      const mk = (audio: unknown) => {
        const c = withOption();
        c.lessons[0].practice[0].options[1].audio = audio;
        return refusal(c);
      };
      expect(mk({ source: "/media/x.m4a", filename: "y.m4a" })).toEqual([`${at} must be { "source": "<absolute path of the .m4a file>" } with an optional "sha256", and nothing else`]);
      expect(mk({ source: "relative/x.m4a" })).toEqual([`${at}.source must be the absolute path of a plain .m4a file (letters, digits, dots, dashes and underscores in the file name; no "..")`]);
      expect(mk({ source: "/media/../x.m4a" })).toEqual([`${at}.source must be the absolute path of a plain .m4a file (letters, digits, dots, dashes and underscores in the file name; no "..")`]);
      for (const sha256 of ["abc", HEX_B.toUpperCase(), HEX_B + "0", HEX_B.slice(1) + "g", 5]) {
        expect(mk({ source: "/media/x.m4a", sha256 })).toEqual([`${at}.sha256 must be 64 lowercase hex characters when given`]);
      }
      const q = withOption();
      q.lessons[0].practice[0].audio = { source: "/media/x.m4a", sha256: "ABC" };
      expect(refusal(q)).toEqual(['lessons[0].practice[0].audio.sha256 must be 64 lowercase hex characters when given']);
    });
  });

  it("keeps refusing a video file name that is not a plain .mp4 name", () => {
    for (const name of ["dcrs-m2-l1.m4a", "dcrs-m2-l1.mp4.sh", "../dcrs-m2-l1.mp4", "dcrs m2.mp4"]) {
      const c = laterSample(2);
      c.lessons[0].video.filename = name;
      expect(refusal(c)).toEqual(["lessons[0].video.filename must be a bare key like dcrs-m1-l1.mp4"]);
    }
  });
});

describe("an existing curriculum and grade keep the name and the description an author gave them", () => {
  const curriculumKey = `curriculums|${ID.curriculum}|curriculumname||km`;
  const gradeKey = `grades|${ID.grade}|gradename||km`;
  const handMade = (tablename: string, rowid: string, field: string, en: string, text: string) => ({
    translationid: "33333333-3333-4333-8333-333333333333",
    organisationid: ORG,
    tablename,
    rowid,
    field,
    subkey: "",
    language: "km",
    text,
    sourcehash: sourceHash(en),
    lastupdated: "2026-11-20 08:00:00.000",
  });
  /** A database an admin has edited: another name and description on both rows, with Khmer names of their own. */
  const edited = async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    Object.assign(fake.store.curriculums[ID.curriculum], { curriculumname: "en edited curriculum", curriculumdescription: "en edited curriculum text" });
    Object.assign(fake.store.grades[ID.grade], { gradename: "en edited grade", gradedescription: "en edited grade text" });
    fake.store.contenttranslations = {
      [curriculumKey]: handMade("curriculums", ID.curriculum, "curriculumname", "en edited curriculum", km("edited curriculum")),
      [gradeKey]: handMade("grades", ID.grade, "gradename", "en edited grade", km("edited grade")),
    };
    return fake;
  };
  const planFor = async (fake: Json, content: Json, opts: Json = {}) =>
    planContent(content, ID, { organisationid: ORG, now: NOW, ...opts, existing: await readExisting(fake.conn, content, ID, PLACEHOLDER_QUESTIONS) });
  const step = (p: Json, table: string) => p.steps.find((s: Json) => s.kind === "upsert" && s.table === table);
  const SWITCH_NOTICE = /is (switched off|deleted) in the database/;

  it("reads the two rows (name, description and switches) before anything is written", async () => {
    const fake = await edited();
    const existing = await readExisting(fake.conn, sample(), ID, PLACEHOLDER_QUESTIONS);
    expect(existing.curriculum).toEqual({ curriculumname: "en edited curriculum", curriculumdescription: "en edited curriculum text", curriculumstatus: 1, isdeleted: 0, km: km("edited curriculum") });
    expect(existing.grade).toEqual({ gradename: "en edited grade", gradedescription: "en edited grade text", gradestatus: 1, isdeleted: 0, km: km("edited grade") });
    delete fake.store.curriculums;
    delete fake.store.grades;
    const bare = await readExisting(fake.conn, sample(), ID, PLACEHOLDER_QUESTIONS);
    expect([bare.curriculum, bare.grade]).toEqual([null, null]);
    // read-only: no statement but SELECTs
    const writes = fake.conn.execute.mock.calls.filter(([sql]: [string, unknown[]]) => !/^SELECT/.test(sql));
    expect(writes).toEqual([]);
  });

  it("writes the programme's name, description and Khmer name to rows that are new, as it always did", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    delete fake.store.curriculums;
    delete fake.store.grades;
    const p = await planFor(fake, sample());
    expect(p.names).toEqual({ curriculum: true, grade: true });
    expect(step(p, "curriculums").update).toEqual(["curriculumname", "curriculumdescription"]);
    expect(step(p, "grades").update).toEqual(["gradename", "gradedescription", "points"]);
    // a new row is inserted switched on and not deleted
    expect(step(p, "curriculums").values).toMatchObject({ curriculumstatus: 1, isdeleted: 0 });
    expect(step(p, "grades").values).toMatchObject({ gradestatus: 1, isdeleted: 0 });
    await applyPlan(fake.conn, p);
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumstatus: 1, isdeleted: 0 });
    expect(fake.store.grades[ID.grade]).toMatchObject({ gradestatus: 1, isdeleted: 0 });
    expect(p.notices.filter((n: string) => SWITCH_NOTICE.test(n))).toEqual([]);
    expect(translations(p).filter((v) => v.tablename === "curriculums" || v.tablename === "grades")).toHaveLength(2);
    // a dry run, which reads no database, plans the same
    const dry = planContent(sample(), ID, { organisationid: ORG, now: NOW });
    expect(dry.names).toEqual({ curriculum: true, grade: true });
    expect(step(dry, "curriculums").update).toEqual(step(p, "curriculums").update);
  });

  it("replaces the seed's own placeholders on module 1's first import: name, description and Khmer name", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    const p = await planFor(fake, sample({ programme: bi("programme") }));
    expect(p.names).toEqual({ curriculum: true, grade: true });
    const run = await applyPlan(fake.conn, p);
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumname: "en programme", curriculumdescription: "" });
    expect(fake.store.grades[ID.grade]).toMatchObject({ gradename: "en programme", gradedescription: "" });
    expect(fake.store.contenttranslations[curriculumKey].text).toBe(km("programme"));
    expect(fake.store.contenttranslations[gradeKey].text).toBe(km("programme"));
    expect(run.tables.curriculums.updated).toBe(1);
    expect(run.tables.grades.updated).toBe(1);
  });

  it("keeps an edited name, description and Khmer name through module 1 and through a later module, and the post-write check passes", async () => {
    for (const [content, opts] of [
      [sample({ programme: bi("file programme") }), {}],
      [laterSample(2, { programme: bi("file programme") }), { levelSwitch: "live" }],
    ] as [Json, Json][]) {
      const fake = await edited();
      const khmer = JSON.stringify([fake.store.contenttranslations[curriculumKey], fake.store.contenttranslations[gradeKey]]);
      const p = await planFor(fake, content, opts);
      expect(p.names).toEqual({ curriculum: false, grade: false });
      expect(translations(p).filter((v) => v.tablename === "curriculums" || v.tablename === "grades")).toEqual([]);
      // eslint-disable-next-line no-await-in-loop
      await applyPlan(fake.conn, p); // applyPlan runs verifyPlan, which would throw on a missing translation
      expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumname: "en edited curriculum", curriculumdescription: "en edited curriculum text" });
      expect(fake.store.grades[ID.grade]).toMatchObject({ gradename: "en edited grade", gradedescription: "en edited grade text" });
      expect(JSON.stringify([fake.store.contenttranslations[curriculumKey], fake.store.contenttranslations[gradeKey]])).toBe(khmer);
      expect(Object.keys(fake.store.contenttranslations).filter((k) => /^(curriculums|grades)\|/.test(k)).sort()).toEqual([curriculumKey, gradeKey].sort());
    }
  });

  it("writes no Khmer name against a name the file did not supply, even when the stored name has no Khmer row", async () => {
    const fake = await edited();
    delete fake.store.contenttranslations[curriculumKey];
    delete fake.store.contenttranslations[gradeKey];
    await applyPlan(fake.conn, await planFor(fake, sample({ programme: bi("file programme") })));
    expect(Object.keys(fake.store.contenttranslations).filter((k) => /^(curriculums|grades)\|/.test(k))).toEqual([]);
  });

  it("decides the name and the description separately: an edited description keeps the placeholder name's replacement, an edited name keeps its own", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    fake.store.curriculums[ID.curriculum].curriculumdescription = "en edited curriculum text"; // name still the placeholder
    fake.store.grades[ID.grade].gradename = "en edited grade"; // description still the placeholder
    const p = await planFor(fake, sample({ programme: bi("file programme") }));
    expect(p.names).toEqual({ curriculum: true, grade: false });
    expect(step(p, "curriculums").update).toEqual(["curriculumname"]);
    expect(step(p, "grades").update).toEqual(["gradedescription", "points"]);
    await applyPlan(fake.conn, p);
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumname: "en file programme", curriculumdescription: "en edited curriculum text" });
    expect(fake.store.grades[ID.grade]).toMatchObject({ gradename: "en edited grade", gradedescription: "" });
  });

  it("still recomputes the grade's points, and writes neither row's status nor isdeleted", async () => {
    const fake = await edited();
    Object.assign(fake.store.curriculums[ID.curriculum], { curriculumstatus: 0, isdeleted: 1 });
    Object.assign(fake.store.grades[ID.grade], { gradestatus: 0, isdeleted: 1, points: 5 });
    const p = await planFor(fake, sample({ programme: bi("file programme") }));
    expect(step(p, "curriculums").update).toEqual([]);
    expect(step(p, "grades").update).toEqual(["points"]);
    await applyPlan(fake.conn, p);
    expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumstatus: 0, isdeleted: 1 });
    expect(fake.store.grades[ID.grade]).toMatchObject({ gradestatus: 0, isdeleted: 1, points: 100 });
  });

  describe("a switched off or deleted curriculum or grade stays so", () => {
    const SWITCHED_OFF = (what: string) => `the ${what} is switched off in the database and stays off; this import does not switch it on, and learners are not shown this module while it is off`;
    const DELETED = (what: string) => `the ${what} is deleted in the database and stays deleted; this import does not restore it, and learners are not shown this module while it is deleted`;
    const noticesOf = (p: Json) => p.notices.filter((n: string) => SWITCH_NOTICE.test(n));
    const runs: [string, Json, Json][] = [
      ["module 1", sample({ programme: bi("file programme") }), {}],
      ["module 2", laterSample(2, { programme: bi("file programme") }), { levelSwitch: "live" }],
    ];

    it("is kept by module 1 and by module 2: the rows' switches are not written, the run says so and goes on, and the grade's points are still written", async () => {
      for (const [, content, opts] of runs) {
        const fake = await edited();
        Object.assign(fake.store.curriculums[ID.curriculum], { curriculumstatus: 0 });
        Object.assign(fake.store.grades[ID.grade], { gradestatus: 0, points: 5 });
        // eslint-disable-next-line no-await-in-loop
        const p = await planFor(fake, content, opts);
        expect(step(p, "curriculums").update).not.toContain("curriculumstatus");
        expect(step(p, "grades").update).not.toContain("gradestatus");
        expect(noticesOf(p)).toEqual([SWITCHED_OFF("curriculum"), SWITCHED_OFF("grade")]);
        // eslint-disable-next-line no-await-in-loop
        await applyPlan(fake.conn, p); // the post-write check runs, and must not expect the rows to be on
        expect(fake.store.curriculums[ID.curriculum].curriculumstatus).toBe(0);
        expect(fake.store.grades[ID.grade].gradestatus).toBe(0);
        expect(fake.store.grades[ID.grade].points).not.toBe(5);
        // a second identical run reports no changes
        const before = JSON.stringify(fake.store);
        // eslint-disable-next-line no-await-in-loop
        const again = await applyPlan(fake.conn, await planFor(fake, content, opts));
        for (const c of Object.values(again.tables) as Json[]) expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
        expect(JSON.stringify(fake.store)).toBe(before);
      }
    });

    it("keeps a deleted row deleted, in module 1 and in module 2, and says so", async () => {
      for (const [, content, opts] of runs) {
        const fake = await edited();
        Object.assign(fake.store.curriculums[ID.curriculum], { isdeleted: 1 });
        // eslint-disable-next-line no-await-in-loop
        let p = await planFor(fake, content, opts);
        expect(noticesOf(p)).toEqual([DELETED("curriculum")]);
        // eslint-disable-next-line no-await-in-loop
        await applyPlan(fake.conn, p);
        expect(fake.store.curriculums[ID.curriculum].isdeleted).toBe(1);
        Object.assign(fake.store.curriculums[ID.curriculum], { isdeleted: 0 });
        Object.assign(fake.store.grades[ID.grade], { isdeleted: 1 });
        // eslint-disable-next-line no-await-in-loop
        p = await planFor(fake, content, opts);
        expect(noticesOf(p)).toEqual([DELETED("grade")]);
        // eslint-disable-next-line no-await-in-loop
        await applyPlan(fake.conn, p);
        expect(fake.store.grades[ID.grade].isdeleted).toBe(1);
        expect(fake.store.curriculums[ID.curriculum].isdeleted).toBe(0);
      }
    });

    it("says both when a row is switched off and deleted, and reads the values a MySQL driver may return as text", async () => {
      const fake = await edited();
      Object.assign(fake.store.grades[ID.grade], { gradestatus: "0", isdeleted: "1" });
      expect(noticesOf(await planFor(fake, sample()))).toEqual([SWITCHED_OFF("grade"), DELETED("grade")]);
      Object.assign(fake.store.grades[ID.grade], { gradestatus: "1", isdeleted: "0" });
      expect(noticesOf(await planFor(fake, sample()))).toEqual([]);
    });

    it("says nothing when both rows are on and not deleted, for the seed's placeholder rows and an edited database, and nothing on a dry run", async () => {
      const fresh = fakeConn();
      placeholderRows(fresh.store);
      for (const fake of [fresh, await edited()]) {
        for (const [, content, opts] of runs) {
          // eslint-disable-next-line no-await-in-loop
          expect(noticesOf(await planFor(fake, content, opts))).toEqual([]);
        }
      }
      expect(noticesOf(planContent(sample(), ID, { organisationid: ORG, now: NOW }))).toEqual([]);
    });

    it("never puts the programme's text in a notice, and a row missing from the database is inserted switched on", async () => {
      const fake = await edited();
      Object.assign(fake.store.curriculums[ID.curriculum], { curriculumstatus: 0, isdeleted: 1 });
      expect(noticesOf(await planFor(fake, sample({ programme: { en: "en programme", km: km("programme") } }))).join("\n")).not.toMatch(/edited|programme|[\u1780-\u17ff]/);
      delete fake.store.curriculums;
      delete fake.store.grades;
      const p = await planFor(fake, sample());
      expect(noticesOf(p)).toEqual([]);
      await applyPlan(fake.conn, p);
      expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumstatus: 1, isdeleted: 0 });
      expect(fake.store.grades[ID.grade]).toMatchObject({ gradestatus: 1, isdeleted: 0 });
    });
  });

  it("says plainly that the file's name is not applied, by length only", async () => {
    const fake = await edited();
    const p = await planFor(fake, sample({ programme: bi("file programme") }));
    expect(p.notices.filter((n: string) => /name is kept/.test(n))).toEqual([
      `the curriculum's name is kept as it is in the database (${"en edited curriculum".length} characters) and the file's programme name (${"en file programme".length} characters) is not applied; names are changed in the admin`,
      `the grade's name is kept as it is in the database (${"en edited grade".length} characters) and the file's programme name (${"en file programme".length} characters) is not applied; names are changed in the admin`,
    ]);
    // Khmer stored names are counted in characters, and no name text is in a notice
    fake.store.curriculums[ID.curriculum].curriculumname = km("edited curriculum");
    const khmer = await planFor(fake, sample({ programme: bi("file programme") }));
    const text = khmer.notices.join("\n");
    expect(text).toContain(`${[...km("edited curriculum")].length} characters`);
    expect(text).not.toMatch(/edited curriculum|file programme|\u1780/);
    // a stored name equal to the file's needs no notice
    fake.store.curriculums[ID.curriculum].curriculumname = "en file programme";
    fake.store.grades[ID.grade].gradename = "en file programme";
    expect((await planFor(fake, sample({ programme: bi("file programme") }))).notices.filter((n: string) => /name is kept/.test(n))).toEqual([]);
  });

  it("a second identical run reports no changes, on a database an author edited and on a fresh one", async () => {
    for (const fake of [await edited(), (() => { const f = fakeConn(); placeholderRows(f.store); return f; })()]) {
      // eslint-disable-next-line no-await-in-loop
      await applyPlan(fake.conn, await planFor(fake, sample({ programme: bi("file programme") })));
      const before = JSON.stringify(fake.store);
      // eslint-disable-next-line no-await-in-loop
      const again = await applyPlan(fake.conn, await planFor(fake, sample({ programme: bi("file programme") })));
      for (const c of Object.values(again.tables) as Json[]) expect(c).toMatchObject({ inserted: 0, updated: 0, hidden: 0 });
      expect(JSON.stringify(fake.store)).toBe(before);
    }
  });

  it("builds valid SQL for a row that is kept and has nothing to update: the key is assigned to itself", () => {
    const stmt = statementOf({ kind: "upsert", table: "curriculums", pk: "curriculumid", id: ID.curriculum, values: { curriculumid: ID.curriculum, curriculumname: "x" }, update: [] });
    expect(stmt.sql).toMatch(/ON DUPLICATE KEY UPDATE `curriculumid` = `curriculumid`$/);
    expect(stmt.sql).not.toMatch(/UPDATE\s*$/);
  });

  it("takes only exact placeholders: the seed's text, a changed character, or a different one is a real name", async () => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    expect((await planFor(fake, sample())).names).toEqual({ curriculum: true, grade: true });
    fake.store.curriculums[ID.curriculum].curriculumname = `${SEED_PLACEHOLDER.curriculumname} `;
    fake.store.grades[ID.grade].gradename = SEED_PLACEHOLDER.gradename.toLowerCase();
    expect((await planFor(fake, sample())).names).toEqual({ curriculum: false, grade: false });
  });
});

describe("what a kept row says about its Khmer name, blank values, and the seed's placeholder text", () => {
  const curriculumKey = `curriculums|${ID.curriculum}|curriculumname||km`;
  const gradeKey = `grades|${ID.grade}|gradename||km`;
  const row = (tablename: string, rowid: string, field: string, en: string, text: string) => ({
    translationid: "44444444-4444-4444-8444-444444444444", organisationid: ORG, tablename, rowid, field, subkey: "", language: "km", text, sourcehash: sourceHash(en), lastupdated: "2026-11-20 08:00:00.000",
  });
  const planFor = async (fake: Json, content: Json) =>
    planContent(content, ID, { organisationid: ORG, now: NOW, existing: await readExisting(fake.conn, content, ID, PLACEHOLDER_QUESTIONS) });
  /** A database whose two rows hold the file's English name (so it is "the same"), with the Khmer rows given. */
  const stored = (curriculumKm: string | null, gradeKm: string | null) => {
    const fake = fakeConn();
    placeholderRows(fake.store);
    Object.assign(fake.store.curriculums[ID.curriculum], { curriculumname: "en programme" });
    Object.assign(fake.store.grades[ID.grade], { gradename: "en programme" });
    fake.store.contenttranslations = {};
    if (curriculumKm !== null) fake.store.contenttranslations[curriculumKey] = row("curriculums", ID.curriculum, "curriculumname", "en programme", curriculumKm);
    if (gradeKm !== null) fake.store.contenttranslations[gradeKey] = row("grades", ID.grade, "gradename", "en programme", gradeKm);
    return fake;
  };
  const khmerNotices = (p: Json) => p.notices.filter((n: string) => /Khmer name/.test(n));
  const file = () => sample({ programme: bi("programme") });

  it("reads the stored Khmer name of each row, read-only, null when there is none", async () => {
    const fake = stored(km("one"), null);
    const existing = await readExisting(fake.conn, file(), ID, PLACEHOLDER_QUESTIONS);
    expect([existing.curriculum.km, existing.grade.km]).toEqual([km("one"), null]);
    expect(fake.conn.execute.mock.calls.filter(([sql]: [string, unknown[]]) => !/^SELECT/.test(sql))).toEqual([]);
  });

  it("says, by length only, that a different Khmer name is not applied when the English name is the same", async () => {
    const fake = stored(km("old curriculum"), km("old grade name"));
    const text = khmerNotices(await planFor(fake, file()));
    expect(text).toEqual([
      `the curriculum's Khmer name in the database (${[...km("old curriculum")].length} characters) differs from the file's (${[...km("programme")].length} characters) and is not applied; names are changed in the admin`,
      `the grade's Khmer name in the database (${[...km("old grade name")].length} characters) differs from the file's (${[...km("programme")].length} characters) and is not applied; names are changed in the admin`,
    ]);
    expect(text.join("\n")).not.toMatch(/\u1780|programme/);
  });

  it("says it too when the English name differs and is kept, and when there is no Khmer row at all", async () => {
    const fake = stored(null, km("old grade name"));
    fake.store.curriculums[ID.curriculum].curriculumname = "en edited";
    const p = await planFor(fake, file());
    expect(p.notices.filter((n: string) => /name is kept/.test(n))).toHaveLength(1);
    expect(khmerNotices(p)).toEqual([
      `the curriculum has no Khmer name in the database, and the file's (${[...km("programme")].length} characters) is not applied; names are changed in the admin`,
      `the grade's Khmer name in the database (${[...km("old grade name")].length} characters) differs from the file's (${[...km("programme")].length} characters) and is not applied; names are changed in the admin`,
    ]);
  });

  it("says nothing about the Khmer name when it is the same, or when the row is written because it is new or still the placeholder", async () => {
    expect(khmerNotices(await planFor(stored(km("programme"), km("programme")), file()))).toEqual([]);
    const fresh = fakeConn();
    placeholderRows(fresh.store); // the seed's placeholder names, no Khmer rows: the file's names are written
    expect(khmerNotices(await planFor(fresh, file()))).toEqual([]);
  });

  it("keeps a blank stored name or description, and does not take it for the placeholder", async () => {
    for (const blank of ["", null]) {
      const fake = fakeConn();
      placeholderRows(fake.store);
      Object.assign(fake.store.curriculums[ID.curriculum], { curriculumname: blank, curriculumdescription: blank });
      Object.assign(fake.store.grades[ID.grade], { gradename: blank, gradedescription: blank });
      // eslint-disable-next-line no-await-in-loop
      const p = await planFor(fake, file());
      expect(p.names).toEqual({ curriculum: false, grade: false });
      expect(p.steps.find((s: Json) => s.kind === "upsert" && s.table === "curriculums").update).toEqual([]);
      expect(p.steps.find((s: Json) => s.kind === "upsert" && s.table === "grades").update).toEqual(["points"]);
      // eslint-disable-next-line no-await-in-loop
      await applyPlan(fake.conn, p);
      expect(fake.store.curriculums[ID.curriculum]).toMatchObject({ curriculumname: blank, curriculumdescription: blank });
      expect(fake.store.grades[ID.grade]).toMatchObject({ gradename: blank, gradedescription: blank });
    }
  });

  it("has the seed's placeholder pass write the plan's SEED_PLACEHOLDER text, never a copy of it", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "seed-dcrs-content.js"), "utf8");
    for (const key of ["curriculumname", "curriculumdescription", "gradename", "gradedescription"]) {
      expect(source).toContain(`SEED_PLACEHOLDER.${key}`);
      expect(source).not.toContain(JSON.stringify(SEED_PLACEHOLDER[key]));
    }
  });

  describe("a database without the translations table", () => {
    const khmerSelect = /FROM `contenttranslations` WHERE `tablename` = \? AND `rowid` = \? AND `field` = \?/;
    const read = (fake: Json) => readExisting(fake.conn, file(), ID, PLACEHOLDER_QUESTIONS);

    it("reaches the preflight's refusal with nothing written: the Khmer name is just not known", async () => {
      const fake = fakeConn({ noTranslationsTable: true, selectError: { match: khmerSelect, code: "ER_NO_SUCH_TABLE" } });
      placeholderRows(fake.store);
      Object.assign(fake.store.curriculums[ID.curriculum], { curriculumname: "en programme" });
      Object.assign(fake.store.grades[ID.grade], { gradename: "en programme" });
      const before = JSON.stringify(fake.store);
      const existing = await read(fake);
      expect([existing.curriculum.km, existing.grade.km]).toEqual([undefined, undefined]);
      const p = planContent(file(), ID, { organisationid: ORG, now: NOW, existing });
      expect(khmerNotices(p)).toEqual([]);
      await expect(preflight(fake.conn, p)).rejects.toThrow(/run the migrations first/);
      expect(fake.conn.execute.mock.calls.filter(([sql]: [string, unknown[]]) => !/^SELECT/.test(sql))).toEqual([]);
      expect(JSON.stringify(fake.store)).toBe(before);
    });

    it("throws any other error from that SELECT, and the same error from any other statement", async () => {
      const other = fakeConn({ selectError: { match: khmerSelect, code: "ER_BAD_FIELD_ERROR" } });
      placeholderRows(other.store);
      await expect(read(other)).rejects.toThrow("ER_BAD_FIELD_ERROR");
      for (const match of [/FROM curriculums WHERE/, /FROM grades WHERE/, /FROM `levels` l/, /FROM `lessons`/]) {
        const fake = fakeConn({ selectError: { match, code: "ER_NO_SUCH_TABLE" } });
        placeholderRows(fake.store);
        // eslint-disable-next-line no-await-in-loop
        await expect(read(fake)).rejects.toThrow("ER_NO_SUCH_TABLE");
      }
    });
  });
});
