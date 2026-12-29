// One matching job as an Omega workflow. Its checkpoint is the only thing needed to carry on after a crash.
process.env.OMEGA_TELEMETRY ??= "0"; process.env.DO_NOT_TRACK ??= "1"; process.env.OMEGA_NO_UPDATE_CHECK ??= "1";
import { createHash } from "node:crypto";
import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineWorkflow, inputStep, mapStep, outputStep, tool, toolStep } from "@future-agi/omega-core";
import { Book, columnProblems, guessColumns, tables } from "./book.js";
import { Ledger } from "./ledger.js";
import { batches, matchExact, openCases } from "./exact.js";
import { modelFrom, workWithModel, workWithRules } from "./agent.js";
import { reportOf } from "./report.js";

export const fingerprint = (files) => createHash("sha256").update(files.signups).update("\0").update(files.statement).digest("hex").slice(0, 16);

export function readColumns(files, chosen) {
  const t = tables(files);
  const columns = chosen ?? { signups: guessColumns("signups", t.signups.header, t.signups.body), statement: guessColumns("statement", t.statement.header, t.statement.body) };
  const problems = { signups: columnProblems("signups", columns.signups, t.signups.body), statement: columnProblems("statement", columns.statement, t.statement.body) };
  return { columns, problems, headers: { signups: t.signups.header, statement: t.statement.header } };
}

// What finished before the crash: every batch the checkpoint recorded as done, and nothing else.
export function finishedBatches(checkpoint, part = "decisions") {
  const found = new Map();
  const walk = (v) => {
    if (!v || typeof v !== "object") return;
    if (v.batchDone !== undefined && Array.isArray(v[part])) { found.set(v.batchDone, v[part]); return; }
    for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x);
  };
  walk(checkpoint?.state);
  return found;
}

export async function runMatch({ files, columns: chosen, saved, save = () => {}, tell = () => {}, provider = modelFrom(), atOnce = 2, signal, beforeBatch }) {
  const id = fingerprint(files);
  if (saved && saved.id !== id) throw new Error("That saved progress belongs to different files.");
  let book, ledger, columns = saved?.checkpoint.state.nodes?.read?.content?.columns;
  const open = () => {
    if (book) return;
    book = new Book(files, columns); ledger = new Ledger(book);
    matchExact(book, ledger);
    for (const decisions of finishedBatches(saved?.checkpoint).values()) ledger.load(decisions);
  };

  const registry = new ToolRegistry();
  const step = (name, inputSchema, execute, annotations) => registry.register(tool({ name, description: name.replaceAll("_", " "), inputSchema, execute, ...(annotations ? { annotations } : {}) }));
  const none = { type: "object", properties: {} };

  step("read_files", none, () => {
    const read = readColumns(files, chosen);
    const wrong = [...read.problems.signups.map((p) => `Sign ups: ${p}`), ...read.problems.statement.map((p) => `Statement: ${p}`)];
    if (wrong.length) throw new Error(wrong.join(" "));
    columns = read.columns;
    return { columns };
  }, { readOnly: true, risk: "low" });

  step("match_exact", none, () => {
    open();
    const cases = openCases(book, ledger);
    const work = batches(cases).map((group, batch) => ({ batch, rows: group.flat() }));
    tell({ kind: "exact", count: ledger.rows.size, open: cases.flat().length, batches: work.length });
    return { exact: ledger.rows.size, work };
  }, { readOnly: true, risk: "low" });

  step("work_batch", { type: "object", properties: { batch: { type: "integer" }, rows: { type: "array", items: { type: "integer" } } }, required: ["batch", "rows"] }, async ({ batch, rows }) => {
    open();
    tell({ kind: "batch", batch, rows });
    await beforeBatch?.(batch);
    const before = ledger.refused.length;
    if (provider) await workWithModel({ rows, book, ledger, provider, tell, signal }); else await workWithRules({ rows, book, ledger, tell });
    const left = rows.filter((r) => ledger.isOpen(r));
    if (left.length) ledger.ask({ rows: left, question: "The agent stopped before settling this.", by: "code" });
    const decisions = ledger.decisions().filter((d) => d.rows.some((r) => rows.includes(r)));
    return { batchDone: batch, decisions, refused: ledger.refused.slice(before) };
  }, { idempotent: true, risk: "low" });

  step("settle", none, () => { open(); return { settled: ledger.rows.size, signups: book.signups.length }; }, { readOnly: true, risk: "low" });

  const oneBatch = defineWorkflow({ id: "one-batch", name: "Settle a few unclear sign ups", steps: [inputStep(), toolStep("work", "work_batch", { arguments: { batch: "{{input.batch}}", rows: "{{input.rows}}" } }), outputStep("out", { inputFrom: "nodes.work" })] });
  const workflow = defineWorkflow({
    id: "match-payments", name: "Match sign ups to payments",
    steps: [
      inputStep(),
      toolStep("read", "read_files", { arguments: {} }),
      toolStep("exact", "match_exact", { arguments: {} }),
      mapStep("unclear", oneBatch, { inputFrom: "nodes.exact.content.work", maxConcurrency: atOnce }),
      toolStep("settle", "settle", { arguments: {} }),
      outputStep("final", { inputFrom: "nodes.settle.content" }),
    ],
  }).workflow;

  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools: registry }), journal: false,
    onEvent: async (e) => { if (e.kind === "workflow.checkpointed" && !(e.path?.length)) await save({ v: 1, id, checkpoint: e.checkpoint }); },
  });
  const out = saved ? await runner.resume(workflow, { input: saved.checkpoint.state.input, ...(signal ? { signal } : {}) }, { checkpoint: saved.checkpoint }) : await runner.run(workflow, { input: { id }, ...(signal ? { signal } : {}) });
  if (out.status !== "succeeded") { const why = out.steps.flatMap((s) => [s.error, ...(s.childRuns ?? []).flatMap((c) => c.steps?.map((x) => x.error) ?? [])]).filter(Boolean).at(-1); throw Object.assign(new Error(typeof why === "string" ? why : why?.message ?? `The run ended as ${out.status}.`), { out }); }
  open();
  const refused = [...finishedBatches(out.checkpoints.at(-1), "refused").values()].flat();
  return { ...reportOf(book, ledger, refused, Boolean(provider)), columns: readColumns(files, columns) };
}
