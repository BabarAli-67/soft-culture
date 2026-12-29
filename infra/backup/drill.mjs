/**
 * The practice restore, with no PostgreSQL command line tools needed.
 *
 * In production, backup.sh and restore.sh use pg_dump and pg_restore, which are
 * what you want: they are quick, they know about large objects, and they can
 * restore in parallel. This script exists so the drill can be *rehearsed* on any
 * machine, and so a restore can be proved right rather than assumed: it copies
 * every row out, puts every row back into an empty database, and then compares
 * a fingerprint of each table taken from both sides.
 *
 *   node infra/backup/drill.mjs --from <live url> --to <empty url> [--file dump.jsonl]
 *
 * The target database must already have the schema, from `prisma migrate deploy`.
 * Nothing is ever written to --from.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { createInterface } from "node:readline";
import pg from "pg";

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]?.replace(/^--/, ""), process.argv[i + 1]);

const from = args.get("from");
const to = args.get("to");
const file = args.get("file") ?? "soft-culture-drill.jsonl";
if (!from || !to) {
  console.error("Usage: node infra/backup/drill.mjs --from <url> --to <url> [--file dump.jsonl]");
  process.exit(1);
}
if (from === to) {
  console.error("--from and --to are the same database. The drill restores into a separate one.");
  process.exit(1);
}

const connect = async (url) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
};

/**
 * Every table holding the shop's own data, in a stable order.
 *
 * The migration ledger is left out on purpose: the empty database being
 * restored into has its own, written by `prisma migrate deploy`, and that is
 * the one that must stay. Copying the live ledger over it would say the schema
 * had been built twice.
 */
const NOT_DATA = ["_prisma_migrations"];

async function tablesOf(client) {
  const { rows } = await client.query(`
    SELECT table_name AS name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  return rows.map((row) => row.name).filter((name) => !NOT_DATA.includes(name));
}

/**
 * A fingerprint of a table: how many rows, and one hash over all of them in a
 * fixed order. Two databases holding the same data give the same answer, and a
 * single changed character in a single row changes it.
 */
async function fingerprint(client, table) {
  const { rows } = await client.query(
    `SELECT count(*)::bigint AS rows,
            coalesce(md5(string_agg(line, '' ORDER BY line)), 'empty') AS hash
     FROM (SELECT md5(t.*::text) AS line FROM "${table}" t) AS lines`,
  );
  return { rows: Number(rows[0].rows), hash: rows[0].hash };
}

async function dump() {
  const client = await connect(from);
  const out = createWriteStream(file, { encoding: "utf8" });
  const write = (line) => new Promise((done, fail) => out.write(`${line}\n`, (error) => (error ? fail(error) : done())));

  let total = 0;
  for (const table of await tablesOf(client)) {
    const { rows } = await client.query(`SELECT to_jsonb(t.*) AS row FROM "${table}" t`);
    for (const { row } of rows) await write(JSON.stringify({ table, row }));
    total += rows.length;
    console.log(`  ${table}: ${rows.length}`);
  }
  await new Promise((done) => out.end(done));
  await client.end();
  console.log(`Copied ${total} rows to ${file}`);
}

async function load() {
  const client = await connect(to);
  // Rows come back in whatever order the tables were read, which is not the
  // order the keys point in. Off for this session only, and only in the copy.
  await client.query("SET session_replication_role = replica");
  await client.query("BEGIN");

  let total = 0;
  const reader = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of reader) {
    if (line.trim() === "") continue;
    const { table, row } = JSON.parse(line);
    /**
     * The row goes back the same way it came out: as JSON, with PostgreSQL
     * itself turning each field into the column's own type. Sending the fields
     * one by one would mean guessing, and a text[] or a jsonb column written
     * from a guess comes back subtly wrong.
     */
    await client.query(`INSERT INTO "${table}" SELECT (jsonb_populate_record(NULL::"${table}", $1::jsonb)).*`, [JSON.stringify(row)]);
    total += 1;
  }

  await client.query("COMMIT");
  await client.query("SET session_replication_role = origin");
  await client.end();
  console.log(`Put ${total} rows back`);
}

async function compare() {
  const [live, copy] = await Promise.all([connect(from), connect(to)]);
  const tables = await tablesOf(live);
  let wrong = 0;

  for (const table of tables) {
    const [one, other] = await Promise.all([fingerprint(live, table), fingerprint(copy, table)]);
    const same = one.rows === other.rows && one.hash === other.hash;
    if (!same) wrong += 1;
    console.log(`  ${same ? "same" : "DIFFERENT"}  ${table}: ${one.rows} rows / ${other.rows} rows`);
  }

  await Promise.all([live.end(), copy.end()]);
  if (wrong > 0) {
    console.error(`\n${wrong} table(s) came back wrong.`);
    process.exit(1);
  }
  console.log(`\nEvery one of ${tables.length} tables matches, row for row.`);
}

console.log("Copying out");
await dump();
console.log("Putting back");
await load();
console.log("Comparing");
await compare();
