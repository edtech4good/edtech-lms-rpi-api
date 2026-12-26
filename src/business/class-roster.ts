import { Op } from "sequelize";
import { schoolusers } from "src/models/data-models/schoolusers";
import { standards } from "src/models/data-models/standards";
import { students } from "src/models/data-models/students";
import { notFound } from "./content-access";
import { schoolPredicate, SchoolScope, studentsOfSchool } from "./school-identity";

/**
 * Who is in which class, for the teacher pages.
 *
 * A class is a `standards` row of the school that is not deleted. A learner of a class is a learner of the school
 * whose `standard` is the class, who is not a teacher's own account, and who can sign in: `students.isactive` on, and
 * a login that is there, not deleted, not disabled and with `schooluserstatus` on (the test `AuthBusiness.login`
 * makes). Classes and learners come in natural order.
 */

export interface ClassName {
  standardid: string;
  standardname: string;
}

export interface RosterLearner {
  studentid: string;
  /** "" when the record has none, or only spaces. */
  firstname: string;
  username: string;
  schooluserid: string;
  standard: string | null;
  curriculumids: string[];
}

const collator = new Intl.Collator(["km", "en"], { numeric: true, sensitivity: "base" });

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** "Class 2" before "Class 10", in Latin and in Khmer digits. */
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b);

const lower = (value: unknown): string => String(value ?? "").toLowerCase();
const isOn = (value: unknown): boolean => value === true || value === 1 || value === "1";

export async function classesOfSchool(school: SchoolScope): Promise<ClassName[]> {
  const rows = await standards.findAll({
    where: { [Op.and]: [schoolPredicate(school), { isdeleted: false }] },
    attributes: ["standardid", "standardname"],
  });
  return rows
    .map((row) => ({ standardid: row.standardid, standardname: row.standardname }))
    .sort((a, b) => naturalCompare(a.standardname, b.standardname) || byText(a.standardid, b.standardid));
}

/** The class of this id in the school. Another school's, a deleted one and an unknown id all answer as absent (404). */
export async function classOfSchool(school: SchoolScope, standardid: string): Promise<ClassName> {
  const row = await standards.findOne({
    where: { [Op.and]: [schoolPredicate(school), { isdeleted: false, standardid }] },
    attributes: ["standardid", "standardname"],
  });
  if (!row) throw notFound();
  return { standardid: row.standardid, standardname: row.standardname };
}

/** The learners of the school that match `narrow` and can be listed, in order: two reads, the learners and their logins. */
async function listedLearners(school: SchoolScope, narrow: Record<string, unknown>): Promise<RosterLearner[]> {
  const rows = await students.findAll({
    where: {
      [Op.and]: [studentsOfSchool(school), narrow, { isactive: 1 }, { [Op.or]: [{ is_teacher_acc: false }, { is_teacher_acc: null }] }],
    },
    attributes: ["studentid", "studentfirstname", "standard", "schooluserid", "curriculumids"],
  });
  if (rows.length === 0) return [];
  const logins = await schoolusers.findAll({
    where: { schooluserid: rows.map((row) => row.schooluserid) },
    attributes: ["schooluserid", "schoolusername", "isdisabled", "isdeleted", "schooluserstatus"],
  });
  const usernames = new Map(
    logins
      .filter((login) => !isOn(login.isdisabled) && !isOn(login.isdeleted) && isOn(login.schooluserstatus))
      .map((login) => [lower(login.schooluserid), login.schoolusername]),
  );
  return rows
    .filter((row) => usernames.has(lower(row.schooluserid)))
    .map((row) => ({
      studentid: row.studentid,
      firstname: row.studentfirstname?.trim() ? row.studentfirstname : "",
      username: usernames.get(lower(row.schooluserid)) as string,
      schooluserid: row.schooluserid,
      standard: row.standard ?? null,
      curriculumids: Array.isArray(row.curriculumids) ? row.curriculumids.filter((id) => typeof id === "string" && id.length > 0) : [],
    }))
    .sort((a, b) => naturalCompare(a.firstname, b.firstname) || naturalCompare(a.username, b.username) || byText(a.studentid, b.studentid));
}

export async function learnersOfClasses(school: SchoolScope, classids: string[]): Promise<RosterLearner[]> {
  return classids.length === 0 ? [] : listedLearners(school, { standard: classids });
}

/** One learner of the school who can be listed, else the 404 of absent content. */
export async function learnerOfSchool(school: SchoolScope, studentid: string): Promise<RosterLearner> {
  const [learner] = await listedLearners(school, { studentid });
  if (!learner) throw notFound();
  return learner;
}
