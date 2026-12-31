import type { CallForm, CallTable } from "./binding";
import { callerWithdrawal } from "./acquire";
import { isNativeError } from "./brands";
import { ProducerFailure, asError, callFailure, cancelled, replyFailure } from "./calls-failures";
import {
  ARRAYS,
  ROOM,
  callbackAnswer,
  callbackFailure,
  encode,
  encodeSingles,
  printing,
  takesSingles,
} from "./calls-input";
import type { Printer, Request } from "./calls-input";
import type { Lane, LaneOwner } from "./calls-lanes";
import { turnSpent } from "./calls-port";
import { nextTurn } from "./turns";
import type { PortHooks, PortHost } from "./calls-port";
import { lending } from "./calls-lending";
import { closeReach, registerMethod } from "./calls-registers";
import type { Reach, RegisterEntry } from "./calls-registers";
import type { Lent } from "./calls-lending";
import { inputBudget, moduleQueue } from "./calls-queue";
import { stream } from "./calls-stream";
import type { Source } from "./calls-stream";
import { isClass, partsOf } from "./calls-tables";
import { decode, isColumns, readColumns, readValue, singleIn } from "./calls-values";
import {
  ANSWER,
  ASKED,
  CANCEL,
  CLOSE_PORT,
  CONNECT,
  ERROR,
  FORGOTTEN,
  NEXT_EVENT,
  OPEN_PORT,
  REFUSED,
  RELEASE_OBJECT,
  STAY,
  STOPPED,
  STACK,
  WHY_NAN,
  WITHDRAWN,
  address,
  encodedId,
  portCall,
} from "./calls-wire";
import { withEffect } from "./explained";
import { rollBack } from "./release";
import { closedByUsing, requireAccess, serviceState } from "./ownership";
import type { ServiceState } from "./ownership";
import { requireStack, stackGuard } from "./stack";
import type { Withdrawal } from "./withdrawal";

// Successful acknowledgements and empty polls carry no lane memory.
const emptyReply = new Uint8Array(0);

/** One module of an opened service. */
type Part = {
  reserve: ReturnType<typeof moduleQueue> | undefined;
  input: ReturnType<typeof inputBudget>;
  classes: Classes;
};
type Member = [CallForm, number, Part];
/** The calls of each class. Those of the module itself have no class. */
type Classes = Map<string, { members: Member[]; hold?: (id: number) => object }>;

type Pending = {
  form: CallForm;
  part: Part;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  /**
   * Free what lived as long as the call. Its place stays taken while its work `runsOn`. Where it
   * never `ran`, Rust holds no object of the caller either.
   */
  finish(runsOn?: boolean, ran?: boolean): void;
};

/** How a call that outlives its submission pays for the memory of its arguments. */
type Admission = {
  /** Throws when this much more would not fit. */
  check(bytes: number): void;
  take(bytes: number): void;
};

function success(form: CallForm, value: unknown) {
  return form.fails ? { ok: true, value } : value;
}

/** Stands for a function of a module that the opened build leaves out. */
function missing({ name, later }: CallForm, module: string) {
  return () => {
    const failure = callFailure(
      `${name} did not run. This build of the library has no module ${module}.`,
      "none",
    );
    if (later) return Promise.reject(failure);
    throw failure;
  };
}

function submissionId(outcome: number, bytes: Uint8Array) {
  if (outcome >= REFUSED) throw new ProducerFailure(decode(bytes));
  return singleIn(bytes);
}

/** One opened service. The lanes and the port are the only things that differ between hosts. */
export function openService<T extends object>(
  table: CallTable<T>,
  makeLane: (depth: number, owner: LaneOwner) => Lane,
  makePort: (hooks: PortHooks) => PortHost,
  releaseLibrary?: () => void,
  authorize?: () => boolean,
  /** The functions this host can call with their arguments in registers, by number. */
  registers: (owner: LaneOwner) => ReadonlyMap<number, RegisterEntry> = () => new Map(),
) {
  // A call made inside a callback must not touch the buffers of the call around it.
  const lanes: Lane[] = [];
  let depth = 0;
  const state: ServiceState & LaneOwner = { phase: "open", interrupt };
  const lane = () => (lanes[depth] ??= makeLane(depth, state));
  let port = 0;
  let host: PortHost | undefined;
  const pending = new Map<number, Pending>();
  /** Return both the input budget and any worker place only after Rust drops the work. */
  const leaving = new Map<number, () => void>();
  /**
   * Calls that were let in and have not ended, made on the service or on one of its objects. Only
   * this count decides when the port and the library may go and when the process may end.
   */
  let accepted = 0;
  const entries = registers(state);
  const reaches = new Map<number, Reach>();
  /** Rust keeps objects of the caller and may ask them at any time. */
  let keeping = false;
  function route(number: number, reach: Reach) {
    // Then nothing of the caller can run inside the call, so it needs no bookkeeping around it.
    reach.open = state.phase === "open" && !keeping;
    const { on, fails } = table.calls[number]!;
    // Only an object and an error can need something of the port.
    reach.port = on !== undefined || fails ? port : 0;
  }
  function reroute() {
    for (const [number, reach] of reaches) route(number, reach);
  }
  const stopped = () => state.phase === "stopped";
  function requireRunning() {
    if (stopped()) throw callFailure("The service stopped. Open a new service.", "none");
  }
  function requireOpen() {
    requireRunning();
    if (state.phase === "closing") throw callFailure("The service is closed.", "none");
  }
  // A queued pull owns the port even before we know whether it needs a native poll.
  function holdRead() {
    requireRoom();
    if (state.phase !== "open") return undefined;
    accepted++;
    return ended;
  }
  let awake = false;
  function stayAwake() {
    if (!awake) {
      awake = true;
      host?.busy();
    }
    // A queued caller may need a pending stop receipt to release capacity.
    host?.await?.();
  }
  function ended() {
    if (--accepted) return;
    if (state.phase !== "open") shut();
    else if (awake) {
      awake = false;
      host?.idle();
    }
  }
  /** Stands for this service while arguments are printed. */
  const service: Printer = { request: () => lane().request() };
  /** Which calls make up each class, by module and by class alone. */
  const classes: Classes = new Map();
  const parts = partsOf(table);
  const groups = parts.map(({ name: module, limit, inputLimit, first, absent }, index) => {
    const exports: Record<string, unknown> = Object.create(null);
    const part: Part = {
      reserve: limit === undefined ? undefined : moduleQueue(limit),
      input: inputBudget(inputLimit),
      classes: new Map(),
    };
    for (let number = first; number < (parts[index + 1]?.first ?? table.calls.length); number++) {
      const form = table.calls[number]!;
      const { on } = form;
      // Only object methods need a receiver that arrives in a later reply.
      if (on === undefined) {
        exports[form.name] = absent ? missing(form, module) : method(form, number, part);
        continue;
      }
      const known = part.classes.get(on) ?? { members: [] };
      known.members.push([form, number, part]);
      part.classes.set(on, known);
      if (isClass(on)) classes.set(on, known);
    }
    return Object.freeze(exports);
  });
  // What a directly called function threw. Its caller gets it back once Rust returned.
  let thrown: { cause: unknown } | undefined;

  function rethrow(name: string) {
    if (thrown) throw asError(thrown.cause, name);
  }

  function request(call: number, bytes: Uint8Array) {
    return exchange(call, bytes.length, bytes);
  }

  function exchange(call: number, length: number, bytes?: Uint8Array) {
    const current = lane();
    const packed = current.enter(portCall(port, call), length, bytes);
    if (packed === 0) return emptyReply;
    const outcome = packed % 4;
    const reply = current.reply((packed - outcome) / 4);
    if (outcome) throw callFailure(decode(reply), outcome === REFUSED ? "none" : "uncertain");
    return reply;
  }

  // Wasm runs no thread that could say that something waits.
  function lookAfterwards() {
    if (keeping) host?.poke?.();
  }
  let connected = false;
  const stackIsLeft = stackGuard(() => lane().enter(portCall(0, STACK), 0));
  /** Comes before the first change of whatever has to be undone or finished later. */
  function requireRoom(runsHere = false) {
    // A module without room for the question would trap and stop. A closed library may be unloaded.
    if (host?.poke || state.phase !== "open") requireStack(runsHere);
    else stackIsLeft();
  }
  function connect(name: string) {
    if (connected || !host?.invoke) return;
    let invoker: bigint | undefined;
    try {
      invoker = host.invoke(port);
    } catch (cause) {
      throw callFailure(
        name +
          " did not run: this host refused to let Rust call a function directly." +
          ("Deno" in globalThis ? " Deno needs --allow-ffi without a file name for that." : ""),
        "none",
        { cause },
      );
    }
    if (invoker !== undefined) request(CONNECT, address(invoker));
    connected = true;
  }

  const lent = lending(service, {
    wrap: (type, id) => wrapAny(type, id),
    send: sendDelayedAnswer,
    connect,
    listen: () => host?.ensureListener?.(port),
    keep(keeps) {
      keeping = keeps;
      reroute();
      host?.watch?.(keeps);
    },
  });

  function settle(form: CallForm, outcome: number, bytes: Uint8Array, part: Part): unknown {
    if (outcome >= REFUSED) throw new ProducerFailure(decode(bytes));
    if (outcome === ERROR) return { ok: false, error: readValue(bytes, wrapAny) };
    return success(form, read(form, bytes, part));
  }

  function read(form: CallForm, bytes: Uint8Array, part: Part): unknown {
    switch (form.returns) {
      case "nothing":
        return undefined;
      case "text":
        return decode(bytes);
      case "json":
        return readValue(bytes, wrapAny);
      case "number":
        return singleIn(bytes);
      case "boolean":
        return singleIn(bytes) !== 0;
      case "object": {
        const id = singleIn(bytes);
        // Rust answered None.
        return id === 0 ? null : wrap(form.object, id, part.classes);
      }
      case "stream":
        return stream(
          wrap(form.object, singleIn(bytes), part.classes) as Source,
          holdRead,
          requireOpen,
        );
      default: {
        const Numbers = ARRAYS[form.returns];
        const size = Numbers.BYTES_PER_ELEMENT;
        if (bytes.length % size) throw new RangeError("Incomplete native array element.");
        // A large answer has its own memory. A small one sits in a buffer the next call overwrites.
        const own = bytes.length > ROOM && bytes.byteOffset % size === 0 ? bytes : bytes.slice();
        return new Numbers(own.buffer as ArrayBuffer, own.byteOffset, own.length / size);
      }
    }
  }

  // Rust drops an object nobody closed once JavaScript can no longer reach it.
  let forgotten: FinalizationRegistry<number> | undefined;
  /**
   * The objects that calls in progress were given. Rust reads the arguments of such a call when it
   * starts it, so one closed or forgotten before then goes only when the last of these calls ends.
   */
  const busy = new Map<number, { calls: number; gone: boolean }>();
  function use(ids: number[]) {
    for (const id of ids) {
      const user = busy.get(id);
      if (user) user.calls++;
      else busy.set(id, { calls: 1, gone: false });
    }
  }
  function used(ids: number[]) {
    for (const id of ids) {
      const user = busy.get(id)!;
      if (--user.calls) continue;
      busy.delete(id);
      if (user.gone) releaseObject(id);
    }
  }
  function releaseObject(id: number) {
    const user = busy.get(id);
    if (user) user.gone = true;
    else {
      letGo(RELEASE_OBJECT, encodedId(id));
      lookAfterwards();
    }
  }
  /** Give something back. A module that stopped has nothing left to release. */
  function letGo(call: number, bytes: Uint8Array) {
    try {
      if (port) request(call, bytes);
    } catch (error) {
      if (!(isNativeError(error) && "effect" in error && error.effect === "none")) throw error;
    }
  }

  /** An object from anywhere in an answer. Its class can belong to any joined module. */
  const wrapAny = (type: string, id: number) => wrap(type, id, classes);

  function wrap(type = "", id: number, from: Classes) {
    let known = from.get(type);
    // JavaScript can only hold and close an object without methods.
    if (!known) from.set(type, (known = { members: [] }));
    return (known.hold ??= classOf(type, known.members))(id);
  }

  /**
   * Its methods are getters on one prototype, so an object costs the same whatever it can do. Twenty
   * functions of its own cost each object seven times as long to make. A getter binds its method on
   * first use, because a method taken off an object still belongs to it and keeps it alive.
   */
  function classOf(type: string, members: Member[]) {
    const registry = (forgotten ??= new FinalizationRegistry(releaseObject));
    class Kept {
      #id: number | undefined;
      #methods: Function[] | undefined;
      constructor(id: number) {
        this.#id = id;
        registry.register(this, id, this);
        Object.freeze(this);
      }
      static identify(object: Kept) {
        const id = object.#id;
        if (id === undefined) throw callFailure("This " + type + " is closed.", "none");
        // Its number names something else there.
        if (printing && printing !== service)
          throw callFailure("This " + type + " belongs to another opened service.", "none");
        printing?.named?.push(id);
        return id;
      }
      static close(object: Kept) {
        const id = object.#id;
        if (id === undefined) return;
        // Rust first, and it needs no room. Where the stack ends before the rest, closing again or the
        // collector says it once more, which changes nothing, because no other object gets this number.
        releaseObject(id);
        object.#id = undefined;
        registry.unregister(object);
      }
      static bound(object: Kept, at: number, bind: (object: Kept) => Function) {
        return ((object.#methods ??= [])[at] ??= bind(object));
      }
    }
    const { prototype } = Kept;
    Reflect.deleteProperty(prototype, "constructor");
    Object.setPrototypeOf(prototype, closedByUsing);
    // Getters do not show when somebody prints an object.
    Object.defineProperty(prototype, Symbol.toStringTag, { value: type });
    const offer = (name: string, at: number, bind: (object: Kept) => Function) =>
      Object.defineProperty(prototype, name, {
        get(this: Kept) {
          return Kept.bound(this, at, bind);
        },
      });
    for (const [at, [form, number, part]] of members.entries())
      offer(form.name, at, (object) => method(form, number, part, () => Kept.identify(object)));
    offer("close", members.length, (object) => () => Kept.close(object));
    // Lets the object stand in an argument list.
    offer("toJSON", members.length + 1, (object) => () => Kept.identify(object));
    return (id: number) => new Kept(id);
  }

  /**
   * A call that answers at once. Many of these functions run for a few nanoseconds, so all of it
   * stands in one frame: split over three it took half as long again.
   */
  function throughMemory(form: CallForm, number: number, part: Part, identify?: () => number) {
    const { name, returns } = form;
    const lends = form.takes.some((crosses) => crosses === "function" || crosses === "interface");
    // Rust keeps an object until somebody here closes it, so its number may not get lost.
    const handsOver = /^(object|stream|json)$/.test(returns);
    const singles = takesSingles(form);
    return (...args: unknown[]) => {
      requireOpen();
      // Rust can also ask an object it kept from an earlier call.
      if (lends || (keeping && connected)) requireRoom(true);
      // The stack of a module ends inside it, and then nothing of it is left to lose.
      else if (handsOver && !host?.poke) requireRoom();
      const object = identify?.();
      const current = lane();
      const outer = thrown;
      thrown = undefined;
      let entered = false;
      let given: Lent | undefined;
      let ran = false;
      accepted++;
      depth++;
      try {
        if (lends) given = lent.lend(form, args);
        const { length, bytes } = singles
          ? encodeSingles(service, form, args, object, current)
          : encode(service, form, args, object, current);
        if (!singles) {
          // A getter can have closed the object or stopped the module.
          requireRunning();
          identify?.();
        }
        requireAccess(authorize);
        ran = entered = true;
        const packed = current.enter(portCall(port, number), length, bytes);
        const outcome = packed & 3;
        ran = outcome !== REFUSED;
        rethrow(name);
        try {
          if (outcome === 0) {
            // These need no view of the reply, which would take as long as the call.
            if (returns === "nothing") return success(form, undefined);
            if (returns === "number") return success(form, current.answer());
            if (returns === "boolean") return success(form, current.answer() !== 0);
          }
          return settle(form, outcome, current.reply((packed - outcome) / 4), part);
        } catch (cause) {
          throw replyFailure(name, outcome, cause);
        }
      } catch (error) {
        throw withEffect(error, entered ? "uncertain" : "none");
      } finally {
        // The stack can be spent here, and then a call would skip the rest. An ordinary one makes
        // none, and one that lent something was sure of its stack before it began.
        depth--;
        // A trap ends every enclosing call, even if JS catches it and
        // returns a value. Release its cause with the outermost frame.
        if (!depth || state.phase !== "stopped") thrown = outer;
        if (given) lent.reclaim(given, ran);
        if (accepted > 1 || (!awake && state.phase === "open")) accepted--;
        else ended();
        if (keeping) lookAfterwards();
      }
    };
  }

  /** What a function that answers at once left behind instead of a number. */
  function whyNaN(form: CallForm, part: Part) {
    const current = lane();
    const packed = current.enter(portCall(0, WHY_NAN), 0);
    const outcome = packed % 4;
    if (!outcome) return success(form, Number.NaN);
    try {
      return settle(form, outcome, current.reply((packed - outcome) / 4), part);
    } catch (cause) {
      throw replyFailure(form.name, outcome, cause);
    }
  }

  function directMethod(form: CallForm, number: number, part: Part, identify?: () => number) {
    const general = throughMemory(form, number, part, identify);
    const enter = entries.get(number);
    if (!enter) return general;
    let reach = reaches.get(number);
    if (!reach) {
      reach = { open: false, port: 0, general, whyNaN: () => whyNaN(form, part) };
      route(number, reach);
      reaches.set(number, reach);
    }
    return registerMethod(form, enter, reach, authorize, identify, identify && general);
  }

  function method(form: CallForm, number: number, part: Part, identify?: () => number) {
    if (!form.later) return directMethod(form, number, part, identify);
    // Only the private stream source has already passed admission in the iterator's next().
    const poll = form.on !== undefined && !isClass(form.on);
    /** Every call that gets past this has to reach `ended`. */
    function letIn(signal?: Withdrawal) {
      if (!poll) requireOpen();
      // `submit` asks again before it enters. A call can wait long for that, so refuse it now.
      requireAccess(authorize);
      stillWanted(signal);
      accepted++;
    }
    // Conversion can run getters, and a wait can take any time. Either can cancel the call or close
    // its object. An abort event already delivered there will never reach a new waiter.
    function stillWanted(signal?: Withdrawal) {
      // A call admitted before waiter loss can resume from the queue
      // afterwards. Ordinary close, in contrast, lets it finish.
      requireRunning();
      if (signal?.aborted) throw cancelled(form, false, signal.reason);
      return identify?.();
    }
    const encodes = takesSingles(form) ? encodeSingles : encode;
    /** Write the arguments and keep every object among them, and the one with this method. */
    function write(
      uses: number[],
      args: unknown[],
      object: number | undefined,
      share?: Lane,
      fits?: (bytes: number) => void,
    ) {
      const named = object === undefined ? [] : [object];
      const outer = service.named;
      service.named = named;
      try {
        return encodes(service, form, args, object, share, fits);
      } finally {
        service.named = outer;
        use(named);
        uses.push(...named);
      }
    }
    const submit = (
      uses: number[],
      args: unknown[],
      prepared?: Request,
      signal?: Withdrawal,
      admission?: Admission,
    ) => {
      const object = stillWanted(signal);
      const outer = thrown;
      thrown = undefined;
      const current = lane();
      let entered = false;
      depth++;
      try {
        const { length, bytes } = prepared ?? write(uses, args, object, current, admission?.check);
        if (!prepared) {
          stillWanted(signal);
          admission?.take(length);
        }
        // Queuing and caller getters can both revoke access after admission. Cleanup and
        // collection of earlier calls still belong to this port even if new work is denied.
        requireAccess(authorize);
        // A direct call needs only the port. Start delivery after validation
        // so refusal still means no effect and leaves direct methods usable.
        host?.ensureListener?.(port);
        entered = true;
        const packed = current.enter(portCall(port, number), length, bytes);
        rethrow(form.name);
        const outcome = packed % 4;
        try {
          return submissionId(outcome, current.reply((packed - outcome) / 4));
        } catch (cause) {
          throw replyFailure(form.name, outcome, cause);
        }
      } catch (error) {
        throw withEffect(error, entered ? "uncertain" : "none");
      } finally {
        depth--;
        // A trap ends every enclosing call, even if JS catches it and
        // returns a value. Release its cause with the outermost frame.
        if (!depth || !stopped()) thrown = outer;
      }
    };
    const position = form.takes.length;
    const reserve = form.unlimited ? undefined : part.reserve;
    // Reject instead of throwing, so a caller handles every failure in one place.
    return async (...args: unknown[]) => {
      // The iterator asked before it counted its read.
      if (!poll) requireRoom();
      const source =
        args.length === position + 1 ? (args.pop() as AbortSignal | undefined) : undefined;
      let signal: Withdrawal | undefined;
      try {
        if (source !== undefined) signal = callerWithdrawal(source);
      } catch (cause) {
        throw withEffect(
          new TypeError("Pass an AbortSignal to " + form.name + " last, or nothing.", { cause }),
          "none",
        );
      }
      letIn(signal);
      let given: Lent | undefined;
      let turn: ReturnType<NonNullable<typeof reserve>> | undefined;
      let holds: number | undefined;
      const uses: number[] = [];
      // A stream reader that cannot read on would never make room.
      const admission: Admission | undefined = form.unlimited
        ? undefined
        : {
            check(bytes) {
              if (!part.input.fits(bytes))
                throw callFailure(
                  form.name +
                    " did not run: the arguments of calls that have not ended fill the inputLimit. Await some of them first.",
                  "none",
                );
            },
            take(bytes) {
              admission!.check(bytes);
              part.input.take(bytes);
              holds = bytes;
            },
          };
      const releaseWork = () => {
        if (holds !== undefined) part.input.give(holds);
        turn?.release();
        used(uses);
      };
      /** The promise releases its callbacks. Only the work releases its resources. */
      const end = (stillRuns: number | undefined, ran: boolean) => {
        lent.reclaim(given, ran);
        if (stillRuns !== undefined) leaving.set(stillRuns, releaseWork);
        else releaseWork();
        ended();
      };
      let id: number;
      try {
        // Idle hosts need not wait for a stop. Collect any receipts before charging new work,
        // or a full budget could refuse the very call that would wake the host again.
        if (!awake && leaving.size) drain();
        given = lent.lend(form, args);
        turn = reserve?.(signal);
        let prepared: Request | undefined;
        if (turn?.ready) {
          prepared = write(uses, args, identify?.(), undefined, admission?.check);
          admission?.take(prepared.length);
          // A small subview may keep a much larger caller buffer alive.
          args.length = 0;
          // A getter can queue us before the first listener exists. Only a
          // pending stop receipt needs a wakeup here. Submitted calls own theirs.
          if (leaving.size) stayAwake();
          await turn.ready;
        }
        id = submit(uses, args, prepared, signal, admission);
      } catch (error) {
        // `submit` spoke for itself. Everything before it only prepares.
        const failure = withEffect(error, "none");
        end(undefined, (failure as { effect?: unknown }).effect !== "none");
        throw failure;
      }
      return new Promise((resolve, reject) => {
        const abort = () => {
          if (pending.get(id) !== recipient) return;
          let started: number | undefined;
          // Even a call that never ran can hold its input until its executor drops it.
          let runsOn: number | undefined;
          try {
            [started, runsOn] = request(CANCEL, encodedId(id, holds !== undefined));
          } catch (cause) {
            // Nobody knows whether the place is free, so nothing may use it.
            interrupt(cause);
            return;
          } finally {
            // A destructor can be waiting for its turn on Wasm.
            host?.poke?.();
          }
          if (started && form.endsItself) return;
          recipient.finish(!!runsOn, !!started);
          reject(cancelled(form, !!started, signal?.reason));
        };
        const recipient: Pending = {
          form,
          part,
          resolve,
          reject,
          finish(runsOn, ran = true) {
            // A cancellation request can reenter delivery. Only the owner
            // still registered can return the place.
            if (pending.get(id) !== recipient) return;
            pending.delete(id);
            signal?.forget(abort);
            end(runsOn ? id : undefined, ran);
          },
        };
        pending.set(id, recipient);
        signal?.watch(abort);
        stayAwake();
        host?.poke?.();
        if (signal?.aborted) abort();
      });
    };
  }

  // Runs when Rust says its queue is no longer empty. It says so once and is silent until the queue
  // was emptied, so whoever stops early has to come back.
  // Zero polls. One waits, which only a thread that stands in for a signal may do.
  const pollEvent = new Uint8Array(1);
  // Keep the head of the queue until it is complete. A second event must
  // neither overtake this answer nor allocate another unfinished result.
  let reading: { id: number; steps: ReturnType<typeof readColumns> } | undefined;
  let delivery: "idle" | "running" | "scheduled" = "idle";
  function drain() {
    // The last caller can cancel after a yield. Let admission collect its
    // receipt now, without reentering an actual callback on the stack.
    if (delivery === "running" || (delivery === "scheduled" && (awake || keeping))) return;
    deliver();
  }
  function resume() {
    if (delivery === "scheduled") deliver();
  }
  // Waiting for a signal that never comes would keep the process, or its exit, waiting too.
  const expectsSignal = () => awake && delivery === "idle" && pending.size + leaving.size > 0;
  /** An answer to a question goes first. Its reply is already the next event. */
  function deliver(answer?: Request) {
    delivery = "running";
    try {
      // Handling an event can close the port.
      for (;;) {
        // An idle port owes no JS answers. Collect stop receipts before
        // admission even if another port has spent this turn.
        if (!answer && (awake || keeping) && turnSpent(reading !== undefined)) {
          delivery = "scheduled";
          nextTurn(resume);
          return;
        }
        if (reading) {
          const call = pending.get(reading.id);
          if (call) {
            try {
              const step = reading.steps.next();
              if (!step.done) continue;
              call.resolve(success(call.form, step.value));
            } catch (error) {
              call.reject(replyFailure(call.form.name, 0, error));
            }
            call.finish();
          }
          reading = undefined;
          continue;
        }
        let event: Uint8Array | undefined;
        if (answer) {
          event = exchange(ANSWER, answer.length, answer.bytes);
          answer = undefined;
          misses = event.length ? 0 : Math.min(misses + 1, 6);
          skips = misses && 2 ** misses;
        } else if (port) event = request(NEXT_EVENT, pollEvent);
        if (!event?.length) break;
        if (event.length === 1 && event[0] === 0) {
          // Give settled siblings a chance to cancel before the next poll,
          // even on hosts whose clock stands still between I/O events.
          delivery = "scheduled";
          queueMicrotask(resume);
          return;
        }
        receive(event);
      }
    } catch (cause) {
      interrupt(cause);
      return;
    }
    delivery = "idle";
    host?.await?.();
  }

  let stop: { cause: unknown } | undefined;
  let cleared = false;
  function interrupt(cause: unknown) {
    if (cleared) return;
    // Storing needs no stack, and its end is what mostly stops a module.
    state.phase = "stopped";
    stop ??= { cause };
    if (depth) thrown ??= stop;
    try {
      requireStack(false);
    } catch {
      queueMicrotask(clearUp);
      return;
    }
    clearUp();
  }

  // A direct trap can strand unrelated promises with no further wakeup.
  // The last admission still owns shutdown.
  function clearUp() {
    if (cleared) return;
    cleared = true;
    const cause = stop?.cause;
    reroute();
    reading = undefined;
    try {
      if (!accepted && port) shut();
    } catch {
      // Whoever calls next hears that the service stopped. Nobody waits here to hear why.
    }
    for (const call of pending.values()) {
      call.reject(callFailure(call.form.name + " was interrupted.", "uncertain", { cause }));
      call.finish();
    }
    for (const [id, give] of leaving) {
      leaving.delete(id);
      give();
    }
  }

  function receive(event: Uint8Array) {
    const header = new DataView(event.buffer, event.byteOffset, event.length);
    const id = header.getUint32(4, true);
    if (event[0] === ASKED) {
      lastQuestion = id;
      return lent.ask(id, header.getUint32(8, true), event.subarray(12));
    }
    if (event[0] === FORGOTTEN) return lent.forget(id);
    if (event[0] === WITHDRAWN) return lent.withdraw(id);
    const call = pending.get(id);
    if (event[0] === STOPPED || !call) {
      // Only a cancellation that promised a receipt reserved this place.
      const releaseWork = leaving.get(id);
      leaving.delete(id);
      return releaseWork?.();
    }
    const outcome = event[1]!;
    const bytes = event.subarray(8);
    // Both lanes collect events larger than ROOM into private storage.
    // Only columns contain no live handles to return on mid-read cancellation.
    if (event.length > ROOM && !outcome && call.form.returns === "json" && isColumns(bytes)) {
      reading = { id, steps: readColumns(bytes) };
      return;
    }
    try {
      call.resolve(settle(call.form, outcome, bytes, call.part));
    } catch (error) {
      call.reject(replyFailure(call.form.name, outcome, error));
    }
    call.finish(false, outcome !== REFUSED);
  }

  // Only delayed answers can wake a future. A direct answer goes
  // straight back to the Rust frame that called us.
  function sendDelayedAnswer(question: number, reply: Request) {
    if (!port || stopped()) return;
    // After questions that came together only the last answer has Rust react.
    if (host?.poke || question !== lastQuestion || delivery !== "idle" || turnSpent(false)) {
      if (replyToCallback(reply)) host?.poke?.();
    } else if (skips) {
      skips--;
      replyToCallback(reply);
    } else {
      (reply.bytes ?? service.request())[4]! |= STAY;
      deliver(reply);
    }
  }

  // Rust mostly reacts within microseconds, with its next question or its result. Staying for that
  // saves waking two threads. A function that works longer between its questions costs the event
  // loop ever fewer looks.
  let lastQuestion = 0;
  let misses = 0;
  let skips = 0;

  function replyToCallback({ length, bytes }: Request) {
    if (!port || stopped()) return false;
    try {
      exchange(ANSWER, length, bytes);
      return true;
    } catch (cause) {
      // Delivery may already have taken effect. Never send a second
      // answer or throw through the native callback frame.
      interrupt(cause);
      return false;
    }
  }

  // Rust calls this on our own stack. Nothing may be thrown through it.
  function invoke(slot: number, length: number) {
    // Rust can keep iterating after a failed callback. A nested trap
    // has already invalidated its memory and every later callback.
    if (stopped()) return;
    let reply: Request;
    const result = lent.invoke(slot, lane, length);
    try {
      if ("cause" in result) throw result.cause;
      if (stopped()) return;
      reply = callbackAnswer(0, service, result.value);
    } catch (cause) {
      // Rust judges what its own object could not do. Only a lent function speaks for the call.
      if (result.own) thrown ??= { cause };
      if (stopped()) return;
      reply = callbackFailure(0, cause);
    }
    replyToCallback(reply);
  }

  function shut() {
    try {
      letGo(CLOSE_PORT, new Uint8Array(1));
    } finally {
      // What stands here ends even where the host refuses the last call to Rust.
      port = 0;
      lent.close();
      host?.close();
      // Rust's own threads outlive their work. Unloading the code under them would crash.
      if (!host) releaseLibrary?.();
    }
  }

  // Finish all fallible projection before Rust retains a callback.
  const methods = table.parts
    ? Object.freeze(Object.fromEntries(parts.map(({ name }, index) => [name, groups[index]])))
    : groups[0]!;
  serviceState.set(methods, state);
  if (table.port) {
    host = makePort({ drain, expectsSignal, invoke, interrupt });
    try {
      port = singleIn(request(OPEN_PORT, address(host.signal)));
    } catch (error) {
      return rollBack(error, shut);
    }
  }
  // The caller and the event source can both end this service. The
  // last admission owns shutdown if either requests it while busy.
  function release() {
    requireRoom();
    for (const reach of reaches.values()) closeReach(reach);
    if (state.phase !== "open") return;
    state.phase = "closing";
    if (!accepted) shut();
  }
  reroute();
  return { exports: methods, release };
}
