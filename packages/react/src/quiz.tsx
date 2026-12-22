import { useState } from "react";
import { field } from "./data.js";
import { defineReader, type Host } from "./registry.js";
import { grade, questions, readQuiz, type Card, type Given, type Study } from "./study.js";

type QuizProps = { model: Study; host?: Host };
const answersPath = "answers/{self}";
const cardsPath = "cards/{self}";

function Questions({ model, host }: QuizProps) {
  const list = questions(model);
  const [progress, setProgress] = useState(() => grade(model, field(host?.readRow?.(answersPath), "answers")));
  const [at, setAt] = useState(() => list.findIndex((q) => !Object.hasOwn(progress.answers, q.id)));
  const [picked, setPicked] = useState<number[]>([]);
  const [word, setWord] = useState("");
  function move(n: number) {
    setPicked([]);
    setWord("");
    setAt(n);
  }
  function store(input: unknown) {
    const next = grade(model, input);
    host?.writeRow?.(answersPath, next);
    setProgress(next);
  }
  const q = list[at];
  if (!q)
    return (
      <>
        <h3 role="status">
          {progress.score} of {list.length} correct
        </h3>
        {model.pass && model.pass <= list.length && (
          <p>{(progress.score ?? 0) >= model.pass ? "Passed." : model.pass + " correct answers required."}</p>
        )}
        <ol>
          {list.map((item) => (
            <li key={item.id}>
              {progress.answers[item.id]?.right ? "✓" : "×"} {item.text}
            </li>
          ))}
        </ol>
        <button
          className="or-next"
          type="button"
          onClick={() => {
            store({});
            move(0);
          }}
        >
          Try again
        </button>
      </>
    );
  const result = Object.hasOwn(progress.answers, q.id) ? progress.answers[q.id] : undefined;
  const next = list.findIndex((item, i) => i > at && !Object.hasOwn(progress.answers, item.id));
  const respond = (given: Given) => store({ ...progress.answers, [q.id]: { given } });
  const choices = q.kind === "truefalse" ? ["True", "False"] : (q.choices ?? []);
  const multi = q.kind === "multi";
  return (
    <>
      <div className="or-progress">
        Question {at + 1} of {list.length}
        <progress aria-label="Quiz progress" value={Object.keys(progress.answers).length} max={list.length} />
      </div>
      <h3>{q.text}</h3>
      {q.kind === "text" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (word.trim() && !result) respond(word.trim());
          }}
        >
          <input
            type="text"
            aria-label="Answer"
            placeholder="Answer"
            autoComplete="off"
            disabled={!!result}
            value={result ? String(result.given) : word}
            onChange={(e) => setWord(e.target.value)}
          />
          {!result && (
            <button className="or-next" disabled={!word.trim()}>
              Check
            </button>
          )}
        </form>
      ) : (
        <div className="or-options">
          {choices.map((choice, i) => {
            const value = q.kind === "truefalse" ? i === 0 : i;
            const right = Array.isArray(q.answer) ? q.answer.includes(i) : q.answer === value;
            const selected = result
              ? Array.isArray(result.given)
                ? result.given.includes(i)
                : result.given === value
              : picked.includes(i);
            return (
              <button
                type="button"
                key={i}
                disabled={!!result}
                data-result={result ? (right ? "right" : selected ? "wrong" : undefined) : undefined}
                aria-pressed={selected}
                onClick={() =>
                  multi ? setPicked(selected ? picked.filter((n) => n !== i) : [...picked, i]) : respond(value)
                }
              >
                <span aria-hidden="true">
                  {result && right ? "✓" : result && selected ? "×" : String.fromCharCode(65 + i)}
                </span>
                {choice}
              </button>
            );
          })}
          {multi && !result && (
            <button type="button" className="or-next" disabled={!picked.length} onClick={() => respond(picked)}>
              Check
            </button>
          )}
        </div>
      )}
      {result && (
        <div className="or-reply" role="status">
          <strong>{result.right ? "Correct." : "Incorrect."}</strong>
          {!result.right && q.kind === "text" && Array.isArray(q.answer) && " " + q.answer[0] + ". "} {q.explain}
          {q.source && <p>{q.source}</p>}
        </div>
      )}
      {result && (
        <button type="button" className="or-next" onClick={() => move(next)}>
          {next === -1 ? "See score" : "Next question"}
        </button>
      )}
    </>
  );
}

function Flashcards({ cards, host }: { cards: Card[]; host?: Host }) {
  const [known, setKnown] = useState(() => {
    const row = host?.readRow?.(cardsPath);
    function ids(key: string) {
      const list = field(row, key);
      return cards.map((c) => c.id).filter((id) => Array.isArray(list) && list.includes(id));
    }
    return { got: ids("got"), missed: ids("missed") };
  });
  const [flipped, setFlipped] = useState(false);
  const card = cards.find((c) => !known.got.includes(c.id) && !known.missed.includes(c.id));
  function store(next: typeof known) {
    host?.writeRow?.(cardsPath, next);
    setKnown(next);
    setFlipped(false);
  }
  if (!card)
    return (
      <>
        <h3 role="status">
          {known.got.length} of {cards.length} remembered
        </h3>
        <button type="button" className="or-next" onClick={() => store({ got: [], missed: [] })}>
          Review again
        </button>
      </>
    );
  return (
    <>
      <div className="or-progress">
        Card {known.got.length + known.missed.length + 1} of {cards.length}
      </div>
      <h3>{card.front}</h3>
      {!flipped ? (
        <button type="button" className="or-next" onClick={() => setFlipped(true)}>
          Show answer
        </button>
      ) : (
        <>
          <p>{card.back}</p>
          <div className="or-actions">
            <button type="button" className="or-next" onClick={() => store({ ...known, got: [...known.got, card.id] })}>
              Remembered
            </button>
            <button
              type="button"
              className="or-next"
              onClick={() => store({ ...known, missed: [...known.missed, card.id] })}
            >
              Missed
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function Quiz({ model, host }: QuizProps) {
  const [review, setReview] = useState(false);
  const hasQuestions = questions(model).length > 0;
  const hasCards = !!model.cards?.length;
  if (!hasQuestions && !hasCards) return <p role="status">No supported questions.</p>;
  return (
    <section className="or-quiz">
      {hasQuestions && hasCards && (
        <div className="or-filter" role="group" aria-label="Study mode">
          <button type="button" aria-pressed={!review} onClick={() => setReview(false)}>
            Questions
          </button>
          <button type="button" aria-pressed={review} onClick={() => setReview(true)}>
            Flashcards
          </button>
        </div>
      )}
      {hasQuestions && (
        <div hidden={review && hasCards}>
          <Questions model={model} host={host} />
        </div>
      )}
      {hasCards && (
        <div hidden={!review && hasQuestions}>
          <Flashcards cards={model.cards!} host={host} />
        </div>
      )}
    </section>
  );
}

export const quiz = defineReader({ marker: "quiz.json", read: readQuiz, View: Quiz });
