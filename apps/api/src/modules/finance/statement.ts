import { BadRequestException } from "@nestjs/common";

/**
 * Reading the file a payment company gives you.
 *
 * Every company lays its file out differently, so rather than demand one shape
 * we look at the header row and work out which column is which. A column is
 * found by any of several names, because JazzCash calls it "Transaction ID"
 * and another calls it "txn_ref". What matters is that the transaction id and
 * the amount are both there; everything else is a bonus.
 */

export interface StatementRow {
  providerTxnId: string;
  amountPaisa: number;
  providerStatus: string;
  settledOn: string | null;
  /** Which line of the file it came from, so a complaint can name it. */
  line: number;
}

/** The names each column goes by, lower-cased and stripped of spaces. */
const COLUMNS = {
  txn: ["transactionid", "txnid", "txnref", "transactionreference", "reference", "paymentid", "trxid"],
  amount: ["amount", "grossamount", "transactionamount", "amountpkr", "value", "totalamount"],
  status: ["status", "transactionstatus", "state", "result"],
  settled: ["settlementdate", "settleddate", "date", "transactiondate", "paymentdate", "createdat"],
} as const;

const tidy = (value: string): string => value.trim().replace(/^\uFEFF/, "").replace(/^"|"$/g, "").trim();
const key = (value: string): string => tidy(value).toLowerCase().replace(/[\s_\-.]/g, "");

/**
 * One line of comma-separated values, with quotes understood.
 *
 * Written out by hand rather than pulled in from a library: a bank file has
 * quoted commas in an address field and little else, and a dependency that
 * reads uploaded files is a dependency worth not having.
 */
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at < line.length; at += 1) {
    const letter = line[at];
    if (quoted) {
      if (letter === '"' && line[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else if (letter === '"') quoted = false;
      else cell += letter;
    } else if (letter === '"') quoted = true;
    else if (letter === ",") {
      cells.push(cell);
      cell = "";
    } else cell += letter;
  }
  cells.push(cell);
  return cells.map((one) => one.trim());
}

/**
 * Rupees to paisa, whatever the file writes them as: "1,250.50", "Rs 1250.5",
 * "(300)" for a refund. A fraction of a paisa is refused rather than rounded,
 * because money that does not add up is the whole point of this screen.
 */
export function paisaOf(written: string): number | null {
  const said = tidy(written);
  if (said === "") return null;
  const minus = /^\(.*\)$/.test(said) || said.startsWith("-");
  const digits = said.replace(/[()]/g, "").replace(/[^0-9.]/g, "");
  if (digits === "" || (digits.match(/\./g) ?? []).length > 1) return null;
  const [whole, part = ""] = digits.split(".");
  if (part.length > 2) return null;
  const paisa = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  if (!Number.isSafeInteger(paisa)) return null;
  return minus ? -paisa : paisa;
}

/** A date in any of the shapes a report writes, or null if it is not one. */
export function dayOfCell(written: string): string | null {
  const said = tidy(written);
  if (said === "") return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(said);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // 28/12/2026 and 28-12-2026, which is how a Pakistani report writes it.
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(said);
  if (local) return `${local[3]}-${local[2]?.padStart(2, "0")}-${local[1]?.padStart(2, "0")}`;
  return null;
}

export interface Statement {
  rows: StatementRow[];
  /** Lines that could not be read at all, with the reason, so nothing is silently dropped. */
  skipped: { line: number; why: string }[];
}

export const MOST_ROWS = 20_000;

/** Reads the whole file, or says plainly why it cannot. */
export function readStatement(csv: string): Statement {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) throw new BadRequestException("That file is empty.");

  const header = splitRow(lines[0] ?? "").map(key);
  const find = (names: readonly string[]): number => header.findIndex((cell) => names.includes(cell));
  const txnAt = find(COLUMNS.txn);
  const amountAt = find(COLUMNS.amount);
  if (txnAt < 0 || amountAt < 0) {
    throw new BadRequestException(
      "That file needs a transaction id column and an amount column. Found: " + header.join(", "),
    );
  }
  const statusAt = find(COLUMNS.status);
  const settledAt = find(COLUMNS.settled);
  if (lines.length - 1 > MOST_ROWS) {
    throw new BadRequestException(`That file has more than ${MOST_ROWS} rows. Split it by month.`);
  }

  const rows: StatementRow[] = [];
  const skipped: { line: number; why: string }[] = [];
  const seen = new Set<string>();

  for (let at = 1; at < lines.length; at += 1) {
    const cells = splitRow(lines[at] ?? "");
    const line = at + 1;
    const txn = tidy(cells[txnAt] ?? "");
    if (txn === "") {
      skipped.push({ line, why: "No transaction id" });
      continue;
    }
    const amountPaisa = paisaOf(cells[amountAt] ?? "");
    if (amountPaisa === null) {
      skipped.push({ line, why: `Could not read the amount "${cells[amountAt] ?? ""}"` });
      continue;
    }
    // The same transaction twice in one file is the file's mistake, not ours.
    if (seen.has(txn)) {
      skipped.push({ line, why: `${txn} appears more than once in this file` });
      continue;
    }
    seen.add(txn);
    rows.push({
      providerTxnId: txn,
      amountPaisa,
      providerStatus: tidy(cells[statusAt] ?? "") || "UNKNOWN",
      settledOn: settledAt < 0 ? null : dayOfCell(cells[settledAt] ?? ""),
      line,
    });
  }

  if (rows.length === 0) throw new BadRequestException("Nothing in that file could be read as a payment.");
  return { rows, skipped };
}
