import type { CallForm } from "./binding";
import { callFailure } from "./calls-failures";
import { takesSingles } from "./calls-input";
import { partsOf } from "./calls-tables";
import type { RawTable } from "./calls-tables";
import { withEffect } from "./explained";
import { requireAccess, selfContained } from "./ownership";

/** Rust takes the number of the port, the number of the object if there is one, and the arguments. */
export type RegisterEntry = (port: number, ...values: number[]) => number;
type Method = (...args: unknown[]) => unknown;

/**
 * Whether Rust has an entry for this function that takes its arguments in registers. The macro
 * makes the same choice in `one_call`.
 */
const inRegisters = (form: CallForm) =>
  !form.later && /^(number|boolean|nothing)$/.test(form.returns) && takesSingles(form);

/** Each such function by its number in the table, with its symbol and how many numbers it takes. */
export function registerSymbols(table: RawTable) {
  const parts = partsOf(table);
  let at = 0;
  return table.calls.flatMap((form, number) => {
    while (parts[at + 1] && parts[at + 1]!.first <= number) at++;
    const { symbol, first, absent } = parts[at]!;
    if (absent || !inRegisters(form)) return [];
    const count = form.takes.length + (form.on === undefined ? 1 : 2);
    return [{ number, symbol: symbol + "_" + (number - first), count }];
  });
}

/**
 * How one function is reached now. Its methods hold nothing else, so one that was taken off a
 * closed service keeps neither the library nor the memory of a module alive.
 */
export type Reach = {
  /**
   * Not while only `general` may run: before the port is open, once the service ends, and while Rust
   * keeps an object of the caller, which it could ask in the middle of any call.
   */
  open: boolean;
  /** Zero where the function needs none, because looking it up takes longer than the call. */
  port: number;
  /** Does the same through memory. It alone refuses, so each refusal has one wording. */
  general: Method;
  /** Asks Rust why it answered `NaN`. */
  whyNaN: () => unknown;
};

export function closeReach(reach: Reach) {
  reach.open = false;
  reach.general = () => {
    throw callFailure("Binding closed. Open a new service.", "none");
  };
  // Only a call that Rust is still in gets here.
  reach.whyNaN = () => {
    throw callFailure("The service was closed during the call. Its answer is lost.", "uncertain");
  };
}

/** Without a conversion that could run code of the caller. NaN and the infinities are refused. */
const fits = (value: unknown, kind: unknown): value is number | boolean =>
  typeof value === kind && +(value as number) - +(value as number) === 0;

/**
 * Calls Rust in registers where everything is as usual, and hands over to `general` otherwise.
 *
 * An engine makes a function fast for what it saw there, so each small number of arguments has its
 * own.
 */
export function registerMethod(
  form: CallForm,
  enter: RegisterEntry,
  reach: Reach,
  authorize: (() => boolean) | undefined,
  identify?: () => number,
  general: Method = (...args) => reach.general(...args),
): Method {
  const { takes, returns, fails } = form;
  const [first, second, third] = takes;
  const { length } = takes;
  const plain = returns === "number" && !fails;
  function finish(raw: number) {
    if (raw !== raw) return reach.whyNaN();
    const value = returns === "number" ? raw : returns === "boolean" ? raw !== 0 : undefined;
    return fails ? { ok: true, value } : value;
  }
  function ofObject(numberOf: () => number): Method | undefined {
    switch (length) {
      case 0:
        return function () {
          if (!reach.open || arguments.length) return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port, numberOf());
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
      case 1:
        return function (a) {
          if (!reach.open || arguments.length !== 1 || !fits(a, first))
            return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port, numberOf(), +a);
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
      case 2:
        return function (a, b) {
          if (!reach.open || arguments.length !== 2 || !fits(a, first) || !fits(b, second))
            return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port, numberOf(), +a, +b);
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
    }
    return undefined;
  }
  function ofModule(): Method | undefined {
    switch (length) {
      case 0:
        return function () {
          if (!reach.open || arguments.length) return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port);
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
      case 1:
        return function (a) {
          if (!reach.open || arguments.length !== 1 || !fits(a, first))
            return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port, +a);
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
      case 2:
        return function (a, b) {
          if (!reach.open || arguments.length !== 2 || !fits(a, first) || !fits(b, second))
            return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port, +a, +b);
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
      case 3:
        return function (a, b, c) {
          if (
            !reach.open ||
            arguments.length !== 3 ||
            !fits(a, first) ||
            !fits(b, second) ||
            !fits(c, third)
          )
            return general(...arguments);
          try {
            requireAccess(authorize);
            const raw = enter(reach.port, +a, +b, +c);
            return plain && raw === raw ? raw : finish(raw);
          } catch (error) {
            throw withEffect(error, "uncertain");
          }
        };
    }
    return undefined;
  }
  function ofMany(...args: unknown[]) {
    if (!reach.open || args.length !== length || !args.every((value, at) => fits(value, takes[at])))
      return general(...args);
    try {
      requireAccess(authorize);
      const given = args.map(Number);
      return finish(
        identify ? enter(reach.port, identify(), ...given) : enter(reach.port, ...given),
      );
    } catch (error) {
      throw withEffect(error, "uncertain");
    }
  }
  const method = (identify ? ofObject(identify) : ofModule()) ?? ofMany;
  // A method of an object is never exposed on its own.
  if (!identify) selfContained.set(method, reach);
  return method;
}
