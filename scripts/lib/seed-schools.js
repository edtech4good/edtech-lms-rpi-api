/**
 * The demo content seed inserts the demo school with INSERT IGNORE, so a school row that is already there (seeded
 * earlier, possibly with an empty `curriculums` list) keeps its list as it was. This puts the seed's own curriculum
 * back into that list, so a re-run of seed:content repairs an older database whichever seed ran first.
 *
 * One UPDATE: the curriculum id is appended to the end of the list only when it is not in it; a NULL list counts
 * as empty; nothing is removed or reordered, and a second run changes nothing. Then a check that the id is in the
 * list. Throws, naming the school, when it is not (the school is missing, for example).
 */
async function ensureSchoolCurriculum(conn, schoolid, curriculumid) {
  await conn.execute(
    `UPDATE schools
        SET curriculums = JSON_ARRAY_APPEND(COALESCE(curriculums, JSON_ARRAY()), '$', ?)
      WHERE schoolid = ?
        AND NOT JSON_CONTAINS(COALESCE(curriculums, JSON_ARRAY()), JSON_ARRAY(?))`,
    [curriculumid, schoolid, curriculumid],
  );
  const [rows] = await conn.execute(
    `SELECT JSON_CONTAINS(COALESCE(curriculums, JSON_ARRAY()), JSON_ARRAY(?)) AS present
       FROM schools
      WHERE schoolid = ?`,
    [curriculumid, schoolid],
  );
  if (!rows.length || Number(rows[0].present) !== 1) {
    throw new Error(`Seed check failed: school ${schoolid} does not list curriculum ${curriculumid} in its curriculums (is the school there?).`);
  }
}

module.exports = { ensureSchoolCurriculum };
