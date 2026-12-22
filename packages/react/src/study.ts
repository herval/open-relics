import { field, record, uniqueIds } from "./data.js";

export type Given = boolean | string | number | number[];
export type Question = {
  id: string;
  kind: string;
  text: string;
  choices?: string[];
  answer: unknown;
  explain?: string;
  source?: string;
};
export type Card = { id: string; front: string; back: string };
export type Study = { title?: string; pass?: number; questions?: Question[]; cards?: Card[] };
export type Progress = { answers: Record<string, { given: Given; right: boolean }>; score?: number };

const supported = ["choice", "multi", "truefalse", "text"];
export const questions = (study: Study) => (study.questions ?? []).filter((q) => supported.includes(q.kind));
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === "string" && s.length > 0);
const index = (q: Question, n: unknown) =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n < (q.choices?.length ?? 0);

function valid(q: Question, value: unknown): value is Given {
  switch (q.kind) {
    case "choice":
      return index(q, value);
    case "multi":
      return (
        Array.isArray(value) &&
        value.length > 0 &&
        new Set(value).size === value.length &&
        value.every((n) => index(q, n))
      );
    case "truefalse":
      return typeof value === "boolean";
    case "text":
      return typeof value === "string" && !!value.trim();
    default:
      return false;
  }
}

export function readQuiz(text: string): Study {
  const study = JSON.parse(text) as Study;
  if (
    !record(study) ||
    (study.questions !== undefined && !Array.isArray(study.questions)) ||
    (study.cards !== undefined && !Array.isArray(study.cards)) ||
    (!study.questions?.length && !study.cards?.length)
  )
    throw Error("Expected questions or cards.");
  uniqueIds(study.questions ?? []);
  uniqueIds(study.cards ?? []);
  for (const card of study.cards ?? []) {
    if (typeof card.front !== "string" || typeof card.back !== "string") throw Error("Invalid card.");
  }
  for (const q of questions(study)) {
    if (
      typeof q.text !== "string" ||
      (q.explain !== undefined && typeof q.explain !== "string") ||
      (q.source !== undefined && typeof q.source !== "string")
    )
      throw Error("Invalid question.");
    if ((q.kind === "choice" || q.kind === "multi") && (!strings(q.choices) || q.choices.length < 2))
      throw Error("Missing choices.");
    if (q.kind === "text" ? !strings(q.answer) : !valid(q, q.answer)) throw Error("Invalid answer.");
  }
  if (
    study.pass !== undefined &&
    (!Number.isInteger(study.pass) || study.pass < 1 || study.pass > (study.questions?.length ?? 0))
  )
    throw Error("Invalid pass mark.");
  return study;
}

export function isRight(q: Question, given: Given) {
  if (!valid(q, given)) return false;
  if (q.kind === "text" && typeof given === "string" && strings(q.answer))
    return q.answer.some((s) => s.trim().toLowerCase() === given.trim().toLowerCase());
  if (q.kind === "multi" && Array.isArray(given) && Array.isArray(q.answer))
    return given.length === q.answer.length && q.answer.every((n) => given.includes(n));
  return given === q.answer;
}

// Recompute correctness from the question IDs and responses, even for a resumed attempt.
// Unknown question kinds remain in the model and never enter the score.
export function grade(study: Study, input: unknown): Progress {
  const active = questions(study);
  const entries = active.flatMap((q) => {
    const given = field(field(input, q.id), "given");
    return valid(q, given) ? [[q.id, { given, right: isRight(q, given) }] as const] : [];
  });
  const answers = Object.fromEntries(entries);
  if (!entries.length || entries.length !== active.length) return { answers };
  return { answers, score: entries.filter(([, result]) => result.right).length };
}
