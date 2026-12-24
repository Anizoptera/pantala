import { adapted } from "./acquire";
import type { Binding } from "native-boundary/binding";
import { cLibrary } from "./c";
import type { CArgument, CCallback, CDeclarations, CFunction, CLibrary } from "native-boundary/c";
import { stopRetry } from "./retry";

/** A function a Blood library marks with `@export`. */
export type BloodFunction = {
  readonly args: readonly Exclude<CArgument, CCallback>[];
  /** A `cstring` is copied. The library still owns the original. */
  readonly returns: CFunction["returns"];
  readonly later?: never;
};
export type BloodDeclarations = Readonly<Record<string, BloodFunction>>;

/** The function started and crashed. What it did before that stays done. */
export interface BloodCrash extends Error {
  readonly effect: "uncertain";
  /** Blood's number for the kind of crash. */
  readonly code: number;
}

// The compiler adds these to every library. A build that renames them with `--rt-prefix` does not
// open, because without them a crash would look like the answer 0.
const runtime = {
  blood_thread_enter: { args: [], returns: "i32" },
  blood_thread_leave: { args: [], returns: "void" },
  blood_last_trap_code: { args: [], returns: "i32" },
  blood_last_trap_msg: { args: [], returns: "cstring" },
} as const satisfies CDeclarations;

/**
 * Experimental. Bind functions of a library built with `blood build --emit cdylib`. The declarations
 * must match its header: a wrong one can corrupt memory, and nothing can check it.
 */
export function bloodLibrary<const D extends BloodDeclarations>(
  file: string,
  declarations: D,
): Binding<CLibrary<D>> {
  const names = Object.keys(declarations);
  for (const name of names) {
    const { args, later }: CFunction = (declarations as Record<string, CFunction>)[name]!;
    // Blood keeps the record of a crash on the thread that ran the call. A `later` call runs on
    // another thread, and a callback can enter the library again and erase the record.
    if (later || args?.some((type) => typeof type === "object" && "callback" in type))
      throw new TypeError(
        "Blood functions take no `later` and no callbacks. To keep the event loop free, open the library in a Worker and call " +
          name +
          " there.",
      );
  }
  // Ours last, so a declaration of the same name cannot replace the crash check.
  const library = cLibrary(file, { ...(declarations as CDeclarations), ...runtime });
  return adapted(library, (exports, release) => {
    const calls = exports as CLibrary<typeof runtime> &
      Record<string, (...args: never[]) => unknown>;
    // Blood asks every foreign thread to register before its first call, and to flush its
    // allocator caches when it is done.
    calls.blood_thread_enter();
    const methods: Record<string, unknown> = Object.create(null);
    for (const name of names) {
      const call = calls[name]!;
      methods[name] = (...args: never[]) => {
        const answer = call(...args);
        // Read before anything else enters the library. The next normal return erases it.
        const code = calls.blood_last_trap_code();
        if (code) throw crash(name, code, calls.blood_last_trap_msg());
        return answer;
      };
    }
    return {
      exports: methods,
      release() {
        try {
          calls.blood_thread_leave();
        } finally {
          release();
        }
      },
    };
  }) as Binding<CLibrary<D>>;
}

function crash(name: string, code: number, message: string | null): BloodCrash {
  const error = new Error(
    name + " crashed. Check what it changed before calling it again. " + (message ?? ""),
  );
  return stopRetry(Object.assign(error, { effect: "uncertain", code } as const));
}
