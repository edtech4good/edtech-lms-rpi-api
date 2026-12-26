import { Model, Op, Sequelize } from "sequelize";
import { Logger } from "src/config";
import { dbinstance } from "src/services/dbservice";

/**
 * A database in memory for specs that drive the real controllers and business classes: every model's reads are
 * answered from `tables` (with where clauses, includes through the models' own associations, COUNT and SUM), and
 * its writes are recorded, not applied. Call `install` in `beforeEach`; `jest.restoreAllMocks()` undoes it.
 * Uses jest, so only specs import it (src/test-support is left out of the build).
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---------------------------------------------------------------------------------------------------------
// the fake database
// ---------------------------------------------------------------------------------------------------------
export const tables = new Map<string, Row[]>();
/** Every write, as `Model.method` (or `instance.method`), in order. */
export const writes: string[] = [];
/** What each of those writes was handed, in the same order. */
export const written: unknown[] = [];
export const rawQueries: string[] = [];
export const rowsOf = (model: any): Row[] => tables.get(model.name) ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any

const test = (value: any, cond: any): boolean => { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (Array.isArray(cond)) return cond.includes(value);
  if (cond === null) return value === null || value === undefined;
  if (cond && typeof cond === "object" && !(cond instanceof Date)) {
    const sym = (s: symbol) => (cond as any)[s]; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (Op.in in cond) return (sym(Op.in) as unknown[]).includes(value);
    if (Op.notIn in cond) return !(sym(Op.notIn) as unknown[]).includes(value);
    if (Op.ne in cond) return sym(Op.ne) === null ? value !== null && value !== undefined : value !== sym(Op.ne);
    if (Op.not in cond) return value !== sym(Op.not);
    if (Op.like in cond) return String(value ?? "").toLowerCase().includes(String(sym(Op.like)).replace(/%/g, "").toLowerCase());
    if (Op.gt in cond) return value > sym(Op.gt);
    if (Op.gte in cond) return value >= sym(Op.gte);
    if (Op.lt in cond) return value < sym(Op.lt);
    if (Op.lte in cond) return value <= sym(Op.lte);
    if (Op.between in cond) return value >= (sym(Op.between) as any[])[0] && value <= (sym(Op.between) as any[])[1]; // eslint-disable-line @typescript-eslint/no-explicit-any
    throw new Error(`the fake database does not know this operator: ${String(Object.getOwnPropertySymbols(cond).map(String))}`);
  }
  // booleans are TINYINT(1): a stored 1 is true
  if (typeof cond === "boolean" && typeof value === "number") return Boolean(value) === cond;
  return value === cond;
};
const matches = (row: Row, where: any): boolean => { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!where) return true;
  for (const key of Reflect.ownKeys(where)) {
    const cond = where[key as string];
    if (key === (Op.and as unknown as symbol)) {
      if (!(cond as any[]).every((w) => matches(row, w))) return false; // eslint-disable-line @typescript-eslint/no-explicit-any
    } else if (key === (Op.or as unknown as symbol)) {
      if (!(cond as any[]).some((w) => matches(row, w))) return false; // eslint-disable-line @typescript-eslint/no-explicit-any
    } else if (typeof key === "symbol") {
      throw new Error(`the fake database does not know this where key: ${String(key)}`);
    } else if (key.startsWith("$")) {
      throw new Error(`the fake database does not evaluate ${key}`);
    } else if (!test(row[key], cond)) return false;
  }
  return true;
};

/** The rows an include brings for one parent row, through the models' own association (hasMany / hasOne / belongsTo), with its where and nested includes. */
const includesOf = (value: any): any[] => (value ? (Array.isArray(value) ? value : [value]) : []).map((inc: any) => (typeof inc === "function" ? { model: inc } : inc)); // eslint-disable-line @typescript-eslint/no-explicit-any
/** The association of a parent model that an include item names (by model, and `as`/`association` when it says). */
const associationOf = (parentModel: any, inc: any): any => // eslint-disable-line @typescript-eslint/no-explicit-any
  Object.values(parentModel.associations ?? {}).find(
    (a: any) => (inc.model ? a.target === inc.model : true) && (!(inc.as ?? inc.association) || a.as === (inc.as ?? inc.association)), // eslint-disable-line @typescript-eslint/no-explicit-any
  );
const includeOf = (parentModel: any, parent: Row, inc: any): { as: string; value: Row | Row[] | null; keep: boolean } => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const assoc: any = associationOf(parentModel, inc); // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!assoc) throw new Error(`the fake database found no association from ${parentModel.name} for ${JSON.stringify(Object.keys(inc))}`);
  const target = assoc.target;
  let found: Row[];
  if (assoc.associationType === "BelongsTo") {
    found = rowsOf(target).filter((t) => t[assoc.targetKey] === parent[assoc.foreignKey]);
  } else {
    const sourceKey = assoc.sourceKey ?? assoc.source.primaryKeyAttribute;
    found = rowsOf(target).filter((t) => t[assoc.foreignKey] === parent[sourceKey]);
  }
  found = found.filter((t) => matches(t, inc.where));
  const nested = includesOf(inc.include);
  const shaped = found
    .map((t) => withIncludes(target, t, nested))
    .filter((t): t is Row => t !== null);
  const required = inc.required ?? Boolean(inc.where);
  const multiple = assoc.isMultiAssociation;
  return { as: assoc.as, value: multiple ? shaped : shaped[0] ?? null, keep: !required || shaped.length > 0 };
};
const withIncludes = (model: any, row: Row, includes: any[] | undefined): Row | null => { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!includes || includes.length === 0) return { ...row };
  const out: Row = { ...row };
  for (const inc of includes) {
    const r = includeOf(model, row, inc);
    if (!r.keep) return null;
    out[r.as] = r.value;
  }
  return out;
};

/** A row as the model's instance would hold it: real Sequelize instances (so `get`, `getDataValue`, `setDataValue`, `toJSON` are Sequelize's own), includes attached. */
const instanceOf = (model: any, row: Row, includes: any[] | undefined): any => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const scalars: Row = {};
  const nested: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const incs = includesOf(includes);
  const names = new Map<string, { model: any; includes: any[] | undefined }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const inc of incs) {
    const assoc: any = associationOf(model, inc); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (assoc) names.set(assoc.as, { model: assoc.target, includes: includesOf(inc.include) });
  }
  for (const [k, v] of Object.entries(row)) {
    if (names.has(k)) nested[k] = v;
    else scalars[k] = v;
  }
  const instance = model.build(scalars);
  instance.isNewRecord = false;
  if (names.size > 0) {
    instance._options.include = incs;
    instance._options.includeNames = [...names.keys()];
    for (const [k, v] of Object.entries(nested)) {
      const sub = names.get(k)!;
      // what Sequelize's own include handling does: the included instances are on dataValues and on the instance itself
      instance[k] = instance.dataValues[k] = Array.isArray(v) ? v.map((r: Row) => instanceOf(sub.model, r, sub.includes)) : v ? instanceOf(sub.model, v, sub.includes) : v;
    }
  }
  return instance;
};

const read = (model: any, options: any = {}): Row[] => { // eslint-disable-line @typescript-eslint/no-explicit-any
  let rows = rowsOf(model).filter((r) => matches(r, options.where));
  const includes = includesOf(options.include);
  const shaped = rows.map((r) => withIncludes(model, r, includes)).filter((r): r is Row => r !== null);
  rows = shaped;
  return rows;
};
/**
 * `[fn("COUNT" | "SUM", col(..)), alias]` among the attributes of a read: the routes' level counts (`grade.countLevels`, which Sequelize turns
 * into a plain COUNT read, and the grouped `COUNT(levelid)` of getusergradesprogess) and the points sums of the lesson routes. Evaluated as
 * MySQL would: the rows that match the where (and the includes), grouped by `group` (one group for all when there is none), one row per
 * group with the plain attributes taken from the group's first row. An ungrouped aggregate answers one row even over no rows (COUNT 0, SUM
 * null), as SQL does. Any other function is not modelled and fails loudly.
 */
type Aggregate = { alias: string; fn: "COUNT" | "SUM"; col: string };
const aggregatesOf = (options: any): Aggregate[] => // eslint-disable-line @typescript-eslint/no-explicit-any
  (options?.attributes ?? [])
    .filter((a: any) => Array.isArray(a) && a[0] && a[0].constructor && a[0].constructor.name === "Fn") // eslint-disable-line @typescript-eslint/no-explicit-any
    .map((a: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const name = String(a[0].fn).toUpperCase();
      if (name !== "COUNT" && name !== "SUM") throw new Error(`the fake database only evaluates COUNT and SUM, not ${a[0].fn}`);
      return { alias: String(a[1]), fn: name as "COUNT" | "SUM", col: String(a[0].args[0]?.col ?? "").split(".").pop() as string };
    });
const aggregate = (model: any, options: any): Row[] => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const aggregates = aggregatesOf(options);
  const rows = read(model, options);
  const groupBy: string[] = options.group ? (Array.isArray(options.group) ? options.group : [options.group]) : [];
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = JSON.stringify(groupBy.map((g) => r[g]));
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  if (groupBy.length === 0 && groups.size === 0) groups.set("[]", []);
  return [...groups.values()].map((members) => {
    const out: Row = {};
    for (const a of options.attributes) {
      if (typeof a === "string") out[a] = members[0]?.[a];
    }
    for (const g of aggregates) {
      if (g.fn === "COUNT") out[g.alias] = members.length;
      else out[g.alias] = members.length === 0 ? null : members.reduce((sum, m) => sum + Number(m[g.col] ?? 0), 0);
    }
    return out;
  });
};
const shape = (model: any, options: any, rows: Row[]) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const includes = includesOf(options?.include);
  return rows.map((r) => (options?.raw ? { ...r } : instanceOf(model, r, includes)));
};

export const install = (sequelize: Sequelize): void => {
  writes.length = 0;
  written.length = 0;
  rawQueries.length = 0;
  const models = Object.values(sequelize.models) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const model of models) {
    jest.spyOn(model, "scope").mockReturnValue(model as never);
    jest.spyOn(model, "findAll").mockImplementation((async (options: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (aggregatesOf(options).length > 0) {
        const out = aggregate(model, options);
        const shaped = options.raw ? out : out.map((r) => instanceOf(model, r, [])); // a read without `raw` answers model instances, as Sequelize does
        return options.plain ? shaped[0] : shaped;
      }
      return shape(model, options, read(model, options));
    }) as never);
    jest.spyOn(model, "findOne").mockImplementation((async (options: any) => shape(model, options, read(model, options).slice(0, 1))[0] ?? null) as never); // eslint-disable-line @typescript-eslint/no-explicit-any
    jest.spyOn(model, "findByPk").mockImplementation((async (pk: unknown) => {
      const row = rowsOf(model).find((r) => r[model.primaryKeyAttribute] === pk);
      return row ? instanceOf(model, row, []) : null;
    }) as never);
    jest.spyOn(model, "count").mockImplementation((async (options: any) => read(model, options).length) as never); // eslint-disable-line @typescript-eslint/no-explicit-any
    jest.spyOn(model, "findAndCountAll").mockImplementation((async (options: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const rows = read(model, options);
      const page = options?.limit ? rows.slice(options.offset ?? 0, (options.offset ?? 0) + options.limit) : rows;
      return { rows: shape(model, options, page), count: rows.length };
    }) as never);
    for (const method of ["create", "bulkCreate", "update", "destroy", "upsert", "findOrCreate", "increment"]) {
      jest.spyOn(model, method).mockImplementation((async (...args: unknown[]) => {
        writes.push(`${model.name}.${method}`);
        written.push(args[0]);
        if (method === "findOrCreate") return [instanceOf(model, (args[0] as any)?.defaults ?? {}, []), true]; // eslint-disable-line @typescript-eslint/no-explicit-any
        if (method === "bulkCreate") return args[0];
        if (method === "update" || method === "destroy") return [0];
        return instanceOf(model, (args[0] as Row) ?? {}, []);
      }) as never);
    }
    for (const method of ["max", "min", "sum"]) jest.spyOn(model, method).mockResolvedValue(0 as never);
  }
  for (const method of ["save", "update", "destroy", "reload", "increment", "decrement"]) {
    jest.spyOn(Model.prototype as any, method).mockImplementation(async function (this: unknown) { // eslint-disable-line @typescript-eslint/no-explicit-any
      writes.push(`instance.${method}`);
      written.push((this as Model).toJSON());
      return this;
    } as never);
  }
  jest.spyOn(dbinstance.getdbinstance(), "query").mockImplementation((async (sql: string) => {
    rawQueries.push(String(sql));
    return [[], undefined];
  }) as never);
  jest.spyOn(dbinstance.getdbinstance(), "transaction").mockImplementation((async () => ({ commit: async () => undefined, rollback: async () => undefined })) as never);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(Logger, "info").mockImplementation((() => Logger) as never);
  jest.spyOn(Logger, "error").mockImplementation((() => Logger) as never);
  jest.spyOn(Logger, "warn").mockImplementation((() => Logger) as never);
};
