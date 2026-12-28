import type { CallForm } from "./binding";
import type { Lane } from "./calls-lanes";
import type { Printer, Request } from "./calls-input";
import { callFailure } from "./calls-failures";
import { isPromise } from "./brands";
import { callbackAnswer, callbackFailure } from "./calls-input";
import { discardUnread, readValue } from "./calls-values";

type Interface = NonNullable<CallForm["interfaces"]>[number];

/** One function Rust can ask for. */
type Loan = {
  /** What it may still use. Gone once Rust let go of the function. */
  active:
    | {
        run: (args: unknown[], signal?: AbortSignal) => unknown;
        service: Printer;
        send: (question: number, reply: Request) => void;
      }
    | undefined;
  /** The caller's object it belongs to. Its failures are Rust's to judge, not those of a call. */
  readonly of?: Interface;
  /** Hears from its signal when Rust stops waiting. */
  readonly stoppable: boolean;
};

/** What one call handed to Rust. */
export type Lent = {
  /** Functions that end with the call. */
  readonly functions: number[];
  /** Objects Rust may keep, by the number of their first function. */
  readonly objects: number[];
};

// Throwing now and rejecting later both run user code when printed.
// Withdrawal can happen before printing or inside the printer itself.
function rejectQuestion(id: number, loan: Loan, error: unknown) {
  if (!loan.active) return;
  const reply = callbackFailure(id, error);
  loan.active?.send(id, reply);
}

// Keep reactions outside the service so a pending promise cannot retain the port
// or the native event buffer. A late value or rejection can itself run user code.
async function answerLater(id: number, loan: Loan, result: unknown, over: () => void) {
  let reply: Request;
  try {
    const value = await result;
    if (!loan.active) return;
    reply = callbackAnswer(id, loan.active.service, value);
  } catch (error) {
    return rejectQuestion(id, loan, error);
  } finally {
    over();
  }
  // Conversion can cancel its own call.
  loan.active?.send(id, reply);
}

/** Rust reads its own `Result`. Anything else would be taken for an answer it is not. */
function sideOf(name: string, said: unknown) {
  if (typeof said === "object" && said !== null && "ok" in said) {
    if (said.ok === true) return { Ok: ("value" in said ? said.value : null) ?? null };
    if (said.ok === false && "error" in said) return { Err: said.error };
  }
  throw new TypeError(name + " has to return { ok: true, value } or { ok: false, error }.");
}

/** Every function of the caller that Rust can run. One service owns them across reentrant calls. */
export function lending(
  service: Printer,
  hooks: {
    wrap: (type: string, id: number) => object;
    /** Send the answer to a question. */
    send: (question: number, reply: Request) => void;
    /** Let Rust call on this thread. */
    connect: (name: string) => void;
    /** Make sure that Rust can be heard at all. */
    listen: () => void;
    /** Hear from Rust while no call runs, for as long as it keeps something. */
    keep: (keeps: boolean) => void;
  },
) {
  const loans = new Map<number, Loan>();
  /** How many numbers each kept object takes, by the first one. */
  const kept = new Map<number, number>();
  /** Questions to kept objects that wait for their answer. */
  const asked = new Map<number, AbortController>();
  let last = 0;

  function lendObject(form: CallForm, wanted: Interface, value: unknown, place: number) {
    if (value === null || value === undefined) {
      if (wanted.optional) return null;
    } else if (typeof value === "object" || typeof value === "function") {
      const { methods, name } = wanted;
      const missing = methods.find(
        (method) => typeof Reflect.get(value, method.name) !== "function",
      );
      if (missing) throw new TypeError("This " + name + " has no function " + missing.name + ".");
      if (methods.some(({ later }) => !later)) hooks.connect(form.name);
      hooks.listen();
      const first = last + 1;
      last += methods.length;
      for (const [index, { name: method, later, fails }] of methods.entries()) {
        loans.set(first + index, {
          active: {
            run(args, signal) {
              if (later) args.push(signal);
              // Looked up again, so that an object can change. It is `this` in its functions.
              const said: unknown = Reflect.apply(Reflect.get(value, method), value, args);
              if (!fails) return said;
              const side = (answer: unknown) => sideOf(name + "." + method, answer);
              return later ? (async () => side(await said))() : side(said);
            },
            service,
            send: hooks.send,
          },
          of: wanted,
          stoppable: later === true,
        });
      }
      kept.set(first, methods.length);
      hooks.keep(true);
      return first;
    }
    throw new TypeError(
      "Pass an object with the functions of " +
        wanted.name +
        " to " +
        form.name +
        " as argument " +
        (place + 1) +
        ".",
    );
  }

  /** Put a number in place of everything Rust can call. */
  function lend(form: CallForm, args: unknown[]): Lent | undefined {
    let lent: Lent | undefined;
    try {
      for (const [place, crosses] of form.takes.entries()) {
        if (crosses === "interface") {
          const wanted = form.interfaces![place]!;
          const first = lendObject(form, wanted, args[place], place);
          args[place] = first;
          if (first !== null) (lent ??= { functions: [], objects: [] }).objects.push(first);
        }
        if (crosses !== "function") continue;
        const argument = args[place];
        if (typeof argument !== "function")
          throw new TypeError(
            "Pass a function to " + form.name + " as argument " + (place + 1) + ".",
          );
        if (!lent?.functions.length && !form.later) hooks.connect(form.name);
        loans.set(++last, {
          active: {
            run: (given) => argument(...given) as unknown,
            service,
            send: hooks.send,
          },
          stoppable: false,
        });
        args[place] = last;
        (lent ??= { functions: [], objects: [] }).functions.push(last);
      }
    } catch (error) {
      reclaim(lent, false);
      throw error;
    }
    return lent;
  }

  function end(slot: number) {
    const loan = loans.get(slot);
    if (loan) loan.active = undefined;
    loans.delete(slot);
  }

  /** Rust dropped an object, or never got it. */
  function forget(first: number) {
    const count = kept.get(first);
    // Rust also says so when it refused the call, and then it went already.
    if (!count) return;
    kept.delete(first);
    for (let slot = first; slot < first + count; slot++) end(slot);
    if (!kept.size) hooks.keep(false);
  }

  /** The call is over. Where Rust never `ran` it, nobody there will say that an object is free. */
  function reclaim(lent: Lent | undefined, ran: boolean) {
    if (!lent) return;
    for (const slot of lent.functions) end(slot);
    if (!ran) for (const first of lent.objects) forget(first);
  }

  // Rust writes `()`, the tuple of a function without arguments, as null.
  function run(loan: Loan | undefined, json: Uint8Array, signal?: AbortSignal) {
    const args = readValue(json, hooks.wrap) as unknown[] | null;
    const lent = loan?.active?.run;
    if (lent) return lent(args ?? [], signal);
    // Its call was cancelled while the question was on its way. The objects in it are ours by now,
    // and nobody else will ever see them to close them.
    discardUnread([args], 0);
    throw new Error("The call that lent this function has ended.");
  }

  return {
    lend,
    reclaim,
    forget,
    /** Run a function whose answer can come later. */
    ask(id: number, slot: number, json: Uint8Array) {
      const loan = loans.get(slot);
      let stop: AbortController | undefined;
      if (loan?.stoppable) asked.set(id, (stop = new AbortController()));
      const over = () => void asked.delete(id);
      try {
        const value = run(loan, json, stop?.signal);
        if (loan) void answerLater(id, loan, value, over);
      } catch (error) {
        over();
        if (loan) return rejectQuestion(id, loan, error);
        // Rust may still await a question that arrived after its slot expired.
        hooks.send(id, callbackFailure(id, error));
      }
    },
    /** Run a function that Rust stands still for. Tells whether a failure belongs to the call. */
    invoke(slot: number, lane: () => Lane, length: number) {
      const loan = loans.get(slot);
      const own = !loan?.of;
      try {
        const value = run(loan, lane().collect(length));
        if (isPromise(value)) {
          value.catch(() => {});
          throw new TypeError("Rust cannot wait for a promise here. Return the value itself.");
        }
        return { value, own };
      } catch (cause) {
        return { cause, own };
      }
    },
    /** Rust stopped waiting for this answer. */
    withdraw(id: number) {
      const stop = asked.get(id);
      asked.delete(id);
      stop?.abort(callFailure("Rust no longer waits for this answer.", "uncertain"));
    },
    /** The port is gone, and with it everything Rust kept. */
    close() {
      for (const slot of loans.keys()) end(slot);
      kept.clear();
      const waiting = [...asked.keys()];
      for (const id of waiting) this.withdraw(id);
    },
  };
}
