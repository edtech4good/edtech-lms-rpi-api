import { Op } from "sequelize";
import { sourceHash } from "src/constants/content-translations";
import { contenttranslations } from "src/models/data-models/contenttranslations";
import { levels } from "src/models/data-models/levels";
import { levelquizquestions } from "src/models/data-models/levelquizquestions";
import { organisations } from "src/models/data-models/organisations";
import { questions } from "src/models/data-models/questions";
import { QuestionController } from "src/modules/question/question.controller";
import { ContentTranslations } from "./content-translations";
import { QuestionBusiness } from "./question.business";

/**
 * The module (level) quiz's questions in the learner's content language: `GET question/level/:levelid` overlays the
 * organisation's translations exactly as `GET question/quiz/:lessonquizid` does. `levels.findOne` and
 * `contenttranslations.findAll` are fakes; Khmer text is an opaque run of code points of the Khmer block.
 */
const ORG = "a1000000-0000-4000-8000-00000000000a";
const khmer = (n: number, from = 0x1780): string => String.fromCodePoint(...Array.from({ length: n }, (_, i) => from + (i % 0x40)));

const BASE_TEXT = "Base question";
const OPTION_ID = "o1000000-0000-4000-8000-000000000001";
const OPTION_TEXT = "Base option";
const TEXT_KM = khmer(6, 0x1790);
const OPTION_KM = khmer(5, 0x17a0);

const question = (questionid: string) => ({
  questionid,
  templatetypeid: 1,
  questiontext: BASE_TEXT,
  questionoptions: [{ questionoptionid: OPTION_ID, questionoptiontext: OPTION_TEXT }],
});

const stored = [
  { rowid: "q1", field: "questiontext", subkey: "", language: "km", text: TEXT_KM, sourcehash: sourceHash(BASE_TEXT) },
  { rowid: "q1", field: "questionoptiontext", subkey: OPTION_ID, language: "km", text: OPTION_KM, sourcehash: sourceHash(OPTION_TEXT) },
  // q2 has no translation row at all
];

let findOneOptions: { where: Record<string, unknown>; include: Array<{ where: Record<string, unknown> }> } | undefined;
let translationQueries: number;

beforeEach(() => {
  translationQueries = 0;
  findOneOptions = undefined;
  jest.spyOn(levels, "hasMany").mockImplementation(() => undefined as never);
  jest.spyOn(levelquizquestions, "belongsTo").mockImplementation(() => undefined as never);
  jest.spyOn(levelquizquestions, "hasOne").mockImplementation(() => undefined as never);
  jest.spyOn(questions, "belongsTo").mockImplementation(() => undefined as never);
  jest.spyOn(levels, "findOne").mockImplementation((async (options: never) => {
    findOneOptions = options;
    return {
      get: () => ({
        levelid: "level1",
        levelquizquestions: [
          { levelquizquestionid: "lqq1", levelquizquestionorder: 1, question: question("q1") },
          { levelquizquestionid: "lqq2", levelquizquestionorder: 2, question: question("q2") },
        ],
      }),
    };
  }) as never);
  jest.spyOn(contenttranslations, "findAll").mockImplementation((async (options: { where: Record<string, unknown> }) => {
    translationQueries += 1;
    const ids = (options.where.rowid as Record<symbol, string[]>)[Op.in as unknown as symbol];
    return stored.filter((r) => ids.includes(r.rowid)).map((r) => ({ ...r }));
  }) as never);
  jest.spyOn(organisations, "scope").mockReturnValue(organisations as never);
  jest.spyOn(organisations, "findOne").mockResolvedValue({ contentlanguage: "en" } as never);
});
afterEach(() => jest.restoreAllMocks());

const asked = () => ContentTranslations.from("1", { organisationid: ORG });

describe("QuestionBusiness.getlevelquestions with translations asked for", () => {
  it("overlays a translation row on the question text and on each answer option", async () => {
    const result = await new QuestionBusiness().getlevelquestions("level1", asked());
    const first = result.levelquizquestions[0].question;
    expect(first.translations).toEqual({ km: { questiontext: TEXT_KM, [`questionoptiontext.${OPTION_ID}`]: OPTION_KM } });
  });

  it("reaches the learning path entries too, as they carry the same question", async () => {
    const result = await new QuestionBusiness().getlevelquestions("level1", asked());
    expect(result.learningpath[0].question.translations.km.questiontext).toBe(TEXT_KM);
  });

  it("a question with no translation keeps its stored text and carries an empty translations object", async () => {
    const result = await new QuestionBusiness().getlevelquestions("level1", asked());
    const second = result.levelquizquestions[1].question;
    expect(second.translations).toEqual({});
    expect(second.questiontext).toBe(BASE_TEXT);
    expect(second.questionoptions[0].questionoptiontext).toBe(OPTION_TEXT);
  });

  it("the stored text is never replaced, and a stale translation is not served", async () => {
    stored[0] = { ...stored[0], sourcehash: sourceHash("an earlier base text") };
    try {
      const result = await new QuestionBusiness().getlevelquestions("level1", asked());
      const first = result.levelquizquestions[0].question;
      expect(first.questiontext).toBe(BASE_TEXT);
      expect(first.translations.km.questiontext).toBeUndefined();
      expect(first.translations.km[`questionoptiontext.${OPTION_ID}`]).toBe(OPTION_KM);
    } finally {
      stored[0] = { ...stored[0], sourcehash: sourceHash(BASE_TEXT) };
    }
  });

  it("asks one translation query for the whole quiz", async () => {
    await new QuestionBusiness().getlevelquestions("level1", asked());
    expect(translationQueries).toBe(1);
  });

  it("still lists only switched-on attach rows of a switched-on level", async () => {
    await new QuestionBusiness().getlevelquestions("level1", asked());
    expect(findOneOptions?.where).toMatchObject({ levelid: "level1", levelstatus: true });
    expect(findOneOptions?.include[0].where).toMatchObject({ levelquizquestionstatus: true });
  });
});

describe("QuestionBusiness.getlevelquestions without the header", () => {
  it("is exactly what it was: no translations key and no translation read", async () => {
    const result = await new QuestionBusiness().getlevelquestions("level1", ContentTranslations.from(undefined, { organisationid: ORG }));
    expect(translationQueries).toBe(0);
    expect(result.levelquizquestions[0].question).not.toHaveProperty("translations");
    expect(organisations.findOne).not.toHaveBeenCalled();
  });
});

describe("GET question/level/:levelid", () => {
  const user = { schoolusername: "u", schooluserid: "su1", studentid: "s1", organisationid: ORG } as never;

  it("with the header: the organisation's content language is at the response root, as for the lesson quiz", async () => {
    const body = await new QuestionController().getlevelquestion("level1", user, "1");
    expect(body).toMatchObject({ error: false, contentlanguage: "en" });
    expect(body.data.levelquizquestions[0].question.translations.km.questiontext).toBe(TEXT_KM);
  });

  it("without the header: the response is exactly the old shape", async () => {
    const body = await new QuestionController().getlevelquestion("level1", user, undefined);
    expect(Object.keys(body).sort()).toEqual(["data", "error"]);
    expect(translationQueries).toBe(0);
  });
});
