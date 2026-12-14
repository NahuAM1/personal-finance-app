import { parse } from "libpg-query";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { ToolError } from "@/lib/ai/agent-tool";
import { AGENT_SCHEMA } from "./agent-schema";

// The first check of the SQL that the model writes for query_database, with the parser of
// Postgres 17 itself: one SELECT, over the views of the schema `agent` (and its own common
// tables), with allowlisted functions, operators and types only. Anything it does not know
// is refused. Then public.agent_query (supabase/migrations/20261213210000_agent_query.sql) runs
// it over copies of the views of the person, read-only, as a role that reads nothing else and
// cannot change role: a query that got past this check still sees only that person's records.

/** The views of the schema `agent`: what the SQL of the agent may read. */
export const AGENT_VIEWS: ReadonlySet<string> = new Set(AGENT_SCHEMA.map(({ name }) => name));

/** About a page of SQL: enough for any question, not for a dump. */
export const MAX_SQL_CHARS = 4_000;

/** The parse nodes a read-only query is made of. Any other node is refused. */
const NODES: ReadonlySet<string> = new Set([
  "SelectStmt",
  "ResTarget",
  "ColumnRef",
  "A_Star",
  "A_Const",
  "A_Expr",
  "A_ArrayExpr",
  "BoolExpr",
  "NullTest",
  "BooleanTest",
  "FuncCall",
  "NamedArgExpr",
  "TypeCast",
  "TypeName",
  "RangeVar",
  "RangeSubselect",
  "RangeFunction",
  "JoinExpr",
  "SortBy",
  "WindowDef",
  "WithClause",
  "CommonTableExpr",
  "CaseExpr",
  "CaseWhen",
  "CoalesceExpr",
  "MinMaxExpr",
  "SubLink",
  "GroupingSet",
  "RowExpr",
  "Alias",
  "List",
  "String",
  "Integer",
  "Float",
  "Boolean",
]);

/** Functions that only compute: aggregates, windows, numbers, days and text. */
const FUNCTIONS: ReadonlySet<string> = new Set([
  // Aggregates.
  "count",
  "sum",
  "avg",
  "min",
  "max",
  "bool_and",
  "bool_or",
  "every",
  "string_agg",
  "array_agg",
  "stddev",
  "stddev_pop",
  "stddev_samp",
  "variance",
  "var_pop",
  "var_samp",
  "percentile_cont",
  "percentile_disc",
  "mode",
  // Windows.
  "row_number",
  "rank",
  "dense_rank",
  "percent_rank",
  "cume_dist",
  "ntile",
  "lag",
  "lead",
  "first_value",
  "last_value",
  "nth_value",
  // Numbers.
  "abs",
  "round",
  "trunc",
  "ceil",
  "ceiling",
  "floor",
  "sign",
  "mod",
  "div",
  "power",
  "sqrt",
  "exp",
  "ln",
  "log",
  "log10",
  "width_bucket",
  // Days.
  "date_trunc",
  "date_part",
  "extract",
  "age",
  "make_date",
  "make_interval",
  "to_char",
  "to_date",
  "to_number",
  "timezone",
  "date_bin",
  "justify_days",
  "justify_interval",
  "generate_series",
  // Text.
  "lower",
  "upper",
  "initcap",
  "length",
  "char_length",
  "btrim",
  "ltrim",
  "rtrim",
  "substring",
  "substr",
  "left",
  "right",
  "concat",
  "concat_ws",
  "replace",
  "position",
  "strpos",
  "split_part",
  "starts_with",
  "translate",
  "regexp_replace",
  "unnest",
]);

/** Comparison, arithmetic, text and pattern operators, and the words of BETWEEN. */
const OPERATORS: ReadonlySet<string> = new Set([
  "=",
  "<>",
  "<",
  ">",
  "<=",
  ">=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "^",
  "||",
  "~~",
  "!~~",
  "~~*",
  "!~~*",
  "~",
  "!~",
  "~*",
  "!~*",
  "BETWEEN",
  "NOT BETWEEN",
  "BETWEEN SYMMETRIC",
  "NOT BETWEEN SYMMETRIC",
]);

/** Types a value may be cast to. */
const TYPES: ReadonlySet<string> = new Set([
  "numeric",
  "decimal",
  "int2",
  "int4",
  "int8",
  "int",
  "integer",
  "smallint",
  "bigint",
  "float4",
  "float8",
  "real",
  "text",
  "varchar",
  "bpchar",
  "char",
  "date",
  "timestamp",
  "timestamptz",
  "interval",
  "bool",
  "boolean",
]);

type Tree = string | number | boolean | null | Tree[] | { [key: string]: Tree };
type Branch = { [key: string]: Tree };

const VIEW_LIST = [...AGENT_VIEWS].join(", ");

function isBranch(value: Tree | undefined): value is Branch {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function refuse(message: string): Result<never, ToolError> {
  return err({ code: "invalid_input", message });
}

/** The words of a qualified name ("pg_catalog"."sum"), or null when it is something else. */
function namesOf(list: Tree | undefined): string[] | null {
  if (!Array.isArray(list)) return null;
  const names: string[] = [];
  for (const item of list) {
    const word = isBranch(item) ? item.String : undefined;
    if (!isBranch(word) || typeof word.sval !== "string") return null;
    names.push(word.sval);
  }
  return names;
}

/** The name, when it is unqualified or in pg_catalog. */
function catalogName(names: string[] | null): string | null {
  if (names === null) return null;
  if (names.length === 1) return names[0];
  if (names.length === 2 && names[0] === "pg_catalog") return names[1];
  return null;
}

/** The names that the query itself gives, wherever they are. */
interface Scope {
  /** The names of its common tables (WITH). */
  commonTables: Set<string>;
  /**
   * The functions in FROM, by the name they are read with (their alias, or the name of the
   * function), with the names of their columns that its alias writes out. A name that is not one
   * of them is not a column: Postgres reads f.name as the call name(f), so `u.current_setting`
   * over `unnest(...) as u` would be current_setting(u). Two functions with the same name keep
   * only the names that both write out.
   */
  functionColumns: Map<string, Set<string>>;
}

function wordsOf(list: Tree | undefined): string[] {
  return namesOf(list) ?? [];
}

function addFunctionRange(range: Branch, scope: Scope): void {
  const alias = isBranch(range.alias) ? range.alias : null;
  const columns = new Set(wordsOf(alias?.colnames));
  const names =
    alias !== null && typeof alias.aliasname === "string"
      ? [alias.aliasname]
      : (Array.isArray(range.functions) ? range.functions : []).flatMap((pair) => {
          const items = isBranch(pair) && isBranch(pair.List) && Array.isArray(pair.List.items) ? pair.List.items : [];
          const call = isBranch(items[0]) && isBranch(items[0].FuncCall) ? items[0].FuncCall : null;
          const words = wordsOf(call?.funcname);
          return words.length > 0 ? [words[words.length - 1]] : [];
        });
  for (const name of names) {
    const known = scope.functionColumns.get(name);
    scope.functionColumns.set(name, known ? new Set([...known].filter((column) => columns.has(column))) : columns);
  }
}

function scopeOf(tree: Tree, scope: Scope): Scope {
  if (Array.isArray(tree)) {
    for (const item of tree) scopeOf(item, scope);
  } else if (isBranch(tree)) {
    for (const [key, value] of Object.entries(tree)) {
      if (key === "CommonTableExpr" && isBranch(value) && typeof value.ctename === "string") {
        scope.commonTables.add(value.ctename);
      }
      if (key === "RangeFunction" && isBranch(value)) addFunctionRange(value, scope);
      scopeOf(value, scope);
    }
  }
  return scope;
}

/** What is wrong with one node of the parse, or null. */
function problemOf(node: string, fields: Branch, scope: Scope): string | null {
  if (node === "SQLValueFunction" || (node === "FuncCall" && catalogName(namesOf(fields.funcname)) === "now")) {
    return "No hay fecha de hoy en la consulta: escribí los días como 'YYYY-MM-DD', tomados de <now>.";
  }
  if (!NODES.has(node)) {
    return node.endsWith("Stmt")
      ? "Solo se puede hacer una consulta SELECT: nada que escriba ni cambie la base."
      : `No se puede usar ${node} en la consulta.`;
  }
  switch (node) {
    case "SelectStmt":
      if (fields.intoClause !== undefined) return "SELECT INTO no está permitido.";
      if (Array.isArray(fields.lockingClause) && fields.lockingClause.length > 0) {
        return "FOR UPDATE y otros bloqueos no están permitidos.";
      }
      return null;
    case "RangeVar": {
      const relation = typeof fields.relname === "string" ? fields.relname : "";
      const schema = typeof fields.schemaname === "string" ? fields.schemaname : null;
      // The database runs the query over copies of these views, which have no schema.
      if (schema === "agent" && AGENT_VIEWS.has(relation) && fields.catalogname === undefined) {
        return `Escribí las vistas sin esquema: ${relation}, no agent.${relation}.`;
      }
      const known = schema === null && AGENT_VIEWS.has(relation);
      const own = schema === null && scope.commonTables.has(relation);
      if (known || own) return null;
      const name = schema === null ? relation : `${schema}.${relation}`;
      return `No existe ${name}. Solo se puede leer de: ${VIEW_LIST}.`;
    }
    case "RangeFunction": {
      // Without an alias, Postgres names the range after what it holds: cast(... as text) is
      // "text", coalesce(...) is "coalesce". With one, the name is the one this check reads.
      const items = (Array.isArray(fields.functions) ? fields.functions : []).map((pair) =>
        isBranch(pair) && isBranch(pair.List) && Array.isArray(pair.List.items) ? pair.List.items[0] : undefined,
      );
      if (items.some((item) => !(isBranch(item) && isBranch(item.FuncCall)))) {
        return "En FROM solo puede ir una función, como generate_series(...) o unnest(...), con un alias.";
      }
      const alias = isBranch(fields.alias) ? fields.alias : null;
      if (alias === null || typeof alias.aliasname !== "string") {
        return "Poné un alias a cada función en FROM, con el nombre de sus columnas: generate_series(...) as g(dia).";
      }
      return null;
    }
    case "ColumnRef": {
      const words = wordsOf((Array.isArray(fields.fields) ? fields.fields : []).filter((field) => !(isBranch(field) && "A_Star" in field)));
      const ending = Array.isArray(fields.fields) ? fields.fields[fields.fields.length - 1] : undefined;
      if (words.length < 2 || (isBranch(ending) && "A_Star" in ending)) return null;
      const [owner, column] = words.slice(-2);
      const columns = scope.functionColumns.get(owner);
      if (columns === undefined || columns.has(column)) return null;
      return `${owner}.${column} no se puede leer: ${owner} es una función en FROM. Nombrá sus columnas en el alias, como generate_series(...) as ${owner}(valor), y leé ${owner}.valor; o usá ${owner} solo.`;
    }
    case "FuncCall": {
      const names = namesOf(fields.funcname);
      const name = catalogName(names);
      if (name !== null && FUNCTIONS.has(name)) return null;
      return `La función ${names?.join(".") ?? "?"} no está permitida.`;
    }
    case "A_Expr": {
      const names = namesOf(fields.name);
      if (names !== null && names.length === 1 && OPERATORS.has(names[0])) return null;
      return `El operador ${names?.join(".") ?? "?"} no está permitido.`;
    }
    case "SubLink": {
      // x = ANY (SELECT ...) keeps its operator here.
      if (fields.operName === undefined) return null;
      const names = namesOf(fields.operName);
      if (names !== null && names.length === 1 && OPERATORS.has(names[0])) return null;
      return `El operador ${names?.join(".") ?? "?"} no está permitido.`;
    }
    case "SortBy":
      return fields.useOp === undefined ? null : "ORDER BY ... USING no está permitido.";
    case "TypeName": {
      const name = catalogName(namesOf(fields.names));
      if (name !== null && TYPES.has(name)) return null;
      return `No se puede convertir a ${namesOf(fields.names)?.join(".") ?? "ese tipo"}.`;
    }
    case "CommonTableExpr":
      // Out of its scope, a name like pg_settings would read the catalog of Postgres.
      if (typeof fields.ctename === "string" && fields.ctename.startsWith("pg_")) {
        return "Los nombres de las consultas WITH no pueden empezar con pg_.";
      }
      return null;
    default:
      return null;
  }
}

function firstProblem(tree: Tree, scope: Scope): string | null {
  if (Array.isArray(tree)) {
    for (const item of tree) {
      const problem = firstProblem(item, scope);
      if (problem) return problem;
    }
    return null;
  }
  if (!isBranch(tree)) return null;
  for (const [key, value] of Object.entries(tree)) {
    // Parse nodes are { NodeName: fields }; fields are lower camel case. A cast keeps its type
    // as a field, so it is checked as a TypeName here.
    const node = /^[A-Z]/.test(key) ? key : key === "typeName" ? "TypeName" : null;
    if (node !== null && isBranch(value)) {
      const problem = problemOf(node, value, scope);
      if (problem) return problem;
    }
    const problem = firstProblem(value, scope);
    if (problem) return problem;
  }
  return null;
}

/** The text of the statement, by the byte offsets that the parser gives. */
function statementText(sql: string, location: number, length: number): string {
  const bytes = Buffer.from(sql, "utf8");
  const end = length > 0 ? location + length : bytes.length;
  return bytes.subarray(location, end).toString("utf8").trim();
}

/** The statement to run when the SQL is one allowed SELECT, or why it is not. */
export async function checkAgentSql(sql: string): Promise<Result<string, ToolError>> {
  if (sql.length > MAX_SQL_CHARS) {
    return refuse(`La consulta es muy larga: como mucho ${MAX_SQL_CHARS} caracteres.`);
  }

  let tree: Tree;
  try {
    tree = JSON.parse(JSON.stringify(await parse(sql)));
  } catch (error) {
    const reason = error instanceof Error ? error.message : "no se pudo leer";
    return refuse(`No es SQL válido: ${reason}.`);
  }

  const statements = isBranch(tree) && Array.isArray(tree.stmts) ? tree.stmts : [];
  if (statements.length !== 1) {
    return refuse("Escribí una sola consulta SELECT.");
  }
  const [only] = statements;
  if (!isBranch(only) || !isBranch(only.stmt) || !isBranch(only.stmt.SelectStmt)) {
    return refuse("Solo se puede hacer una consulta SELECT: nada que escriba ni cambie la base.");
  }

  const problem = firstProblem(only.stmt, scopeOf(only.stmt, { commonTables: new Set(), functionColumns: new Map() }));
  if (problem) return refuse(problem);

  const location = typeof only.stmt_location === "number" ? only.stmt_location : 0;
  const length = typeof only.stmt_len === "number" ? only.stmt_len : 0;
  return ok(statementText(sql, location, length));
}
