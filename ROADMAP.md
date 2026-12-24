# Roadmap

## Maintainer requirements

The [maintainer's HLD](HLD.md) sets the floor. Own reusable Rust ↔ JS behavior in one library. Fully replace `ts-rs`. Cover FFI in both directions, prioritizing Bun, then Node.js, then Deno. Support JS calls into WebAssembly and WebAssembly calls back into JS.

Give callers one typed operation per job. Install only what it needs. Automatically choose the richest permitted answer within the caller's limits. Preserve wire behavior, state and control over effects. Keep long work responsive, progressive and cancellable. Never replay uncertainty or lose cleanup. Minimize disclosure and total work through release. [Truth and limiting harm come first](HLD.md#who-decides).

**Permission.** The maintainer allows edits and local commits in the two consumer projects named in `.private/consumers.md`. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks, a universal Wasm port and a browser commitment still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

**Work order.** Every open task waits for a maintainer decision. Nothing else blocks them.

| Decision | Unblocks |
|---|---|
| Publish the crate and its final name | [UUID bridge](#uuid-bridge) |
| Allow edits in the terminal UI checkout | [Terminal UI](#terminal-ui) |
| Choose the license | [License](#evaluate-organization-specific-license-exclusions) |
| Accept or refuse another native producer | [Blood](#evaluate-blood-as-a-native-producer) |

**Derived design.** The delivery order, interfaces and checks below are proposals. [Injecting a failure after real release](docs/measurements.md#recovery-across-callers) exposed retries in a cached loader and an independent fresh open. Even fixing an inner loader leaves outer callers free to repeat the mistake.

## Protect recovery through the first call

Keep the cached metadata and catalog clients on the [installed factories](#typescript-factories). Use the [caller controls](docs/measurements.md#recovery-across-callers) when changing their bindings. Passing by translating errors or choosing retries in either client fails the delivery.

Each result includes its first [outside client](docs/boundary.md#package-adoption) and the [failure checks](docs/boundary.md#verification) through cleanup and next use. Compare [exposure](docs/boundary.md#release-exposure) and [whole-call cost](docs/measurements.md#avoidable-work) against the incumbent and smaller equivalent answers. Keep installed use and [adoption](#adoption) separate.

**For each installed result** use the [host and build matrix](docs/boundary.md#runtime-coverage). Build once per input set, then run isolated host clients in parallel against that archive. Use the same cases for [selection alone and ordinary calls](docs/boundary.md#selection-and-recovery-checks). A missing host, route or direction fails its claim even if every discovered test passes.

### TypeScript factories

Bind existing exports [as one service per open](docs/boundary.md#from-installation-to-the-ordinary-call). Use the [packed API](README.md#bind-a-service) in the client module. Supply required members, producer conversions, permitted host bindings and lifetime. Export the domain calls. Keep raw handles, adapter outcomes and selector callbacks private.

Share the recovery decision wherever selection remains. Preserve [existing imports and behavior](README.md#when-fallback-is-safe) separately. A thrown error alone cannot grant a retry and the old helpers accept a returned refusal as success. Keep the compiler out of every runtime build.

Reuse the [installed reader and bridge](docs/measurements.md#installed-binding-clients). Preserve both metadata readers, [generated member lookup](docs/boundary.md#resolving-the-interface) and the separate [producer checks](docs/boundary.md#matching-a-call). The fixed reader needs no selector. An independent async open binds conversion and batch together and collects held replies without resubmitting.

## Adoption

In authorized installations [migrate connected retries together](docs/boundary.md#package-adoption). Rebuild embedded copies. [Prove each decision moved](docs/boundary.md#what-to-share), including when a fallback succeeds. Edits: migration tooling, manifests, builds and adopting clients.

On the Rust side switch each authorized consumer per installed feature. For each [exact write](docs/boundary.md#validate-the-final-write), delegate length validation and copying after the producer checks ownership and handles discard. Force refusal in the installed writer alone and require the producer to retain the claim without writing. Keep discard and release local. Edits: manifests, producers, decoders and generated outputs.

### UUID bridge

- [ ] **Replace the conversion and batch wrappers** with a [generated service](README.md#call-rust-from-javascript) once this crate is published. A public repository cannot depend on an unpublished one. Opening and closing already use this library. Remove local length, status and release decisions. Refuse spare capacity without consumption. Collect an overflow once and discard it on the issuing thread. Edits: bridge crate, adapters and generated outputs.

### Terminal UI

- [ ] **Replace text, logic, frame, selection and update ticket handling** once the maintainer names that checkout. Take each independently where ownership allows. Reject stale tickets and wrong lengths without disturbing the other slot. Preserve snapshots, aliases and later writes. Edits: producers, adapters and writeback.

## WebAssembly

Use the [same factory decisions](#typescript-factories) on Bun, Node.js and Deno. Bind [Wasm exports and imports](docs/compatibility.md#wasm-bindings) independently of a native port. A compiled module can be shared without sharing an instance, its authority or its state.

Reuse the [installed calls in both directions](docs/measurements.md#installed-binding-clients). Preserve [instance ownership](README.md#bind-a-wasm-module), independent withdrawal and [startup effect checks](docs/measurements.md#wasm-ownership-and-initialization) across native and Wasm alternatives.

**Proposals, not queued.** No permitted caller needs either yet. Both come from [wasmshake](https://github.com/sudo-kw/wasmshake), read at `4941b31`.

- **Callbacks where the host refuses to compile at run time.** Cloudflare Workers reject `new WebAssembly.Module(bytes)`, so a JS function cannot be turned into a table entry by generating a small module. The alternative reserves slots at the end of the function table at build time. Each slot calls one import with its slot number and JS maps the number to the callback ([mechanism](https://github.com/sudo-kw/wasmshake/blob/4941b31/guide.md#L211-L214)). Limits: a fixed number of slots per signature. When the host creates the table, it must also be told the larger size, or loading fails with `LinkError` ([finding](https://github.com/sudo-kw/wasmshake/blob/4941b31/benchmarks/big-name-targets.md)). Open here: who releases a slot, and what a late call through a reused slot reaches. Promote it when a client must pass callbacks into Wasm on such a host.
- **A module delivered in two files.** A first call to rarely used code can load a second module that shares the first one's memory, globals and table. A call into Wasm cannot wait, so on a browser's main thread the second file must be downloaded before a call can need it ([notes](https://github.com/sudo-kw/wasmshake/blob/4941b31/research/09_wasm_splitting_lazy_loading.md)). A binding must then treat both as one instance: one owner, one close, and a failed second load reported as a failed call that may already have had effects, never as a reason to replay it. Promote it when a client ships such a module.

## Evaluate organization-specific license exclusions

- [ ] **Choose between keeping Apache 2.0 and excluding AI companies.** Only the maintainer can choose. Agent proposal: keep Apache 2.0 unless withholding rights matters more than adoption. The agent that compared the texts runs on a model made by the excluded company, so check the cited clauses rather than the proposal.

| | Apache 2.0 | [MITNC 1.1](https://github.com/the-shop/mitnc/blob/8dea197/LICENSE) | [Apache 2.0-NC](https://github.com/try-works/apachenc/blob/4241b2f/LICENSE) |
|---|---|---|---|
| Who gets no rights | Nobody | Any AI lab whose conduct meets section 2(a). [Version 1.0](https://github.com/the-shop/mitnc/blob/8dea197/versions/MITNC-1.0/LICENSE) named Anthropic instead. | Anthropic and its affiliates by name |
| Independent users sending the code to an AI service | Allowed | Allowed under 2(d), but the service can only keep it for that session | Allowed for their own purposes under section 10 |
| Projects that ship our code | Keep the notices | Their copies of our code stay restricted. They cannot knowingly supply them to an excluded party. | Same |
| Patent grant from contributors | Yes | None written out | Yes, except to excluded parties |
| Open source by the OSI definition | Yes | No, as its own header says | No, because it discriminates against a named company |
| Package metadata | `Apache-2.0` | No standard identifier. Cargo needs `license-file`, npm `SEE LICENSE IN LICENSE`. | Same |

- **For excluding.** It lets the maintainer withhold the work from labs they object to and reserves text and data mining rights. This repository has no public remote, so no public release has granted Apache rights to it yet.
- **Against excluding.** Every consumer that bundles this library inherits the restriction, including a public Apache 2.0 one. Dependency policies that accept only standard identifiers will refuse the package. A user of MITNC 1.1 must judge a lab's conduct to know who is excluded.
- **What cannot change.** The type generator started from MIT code by another author. Its notice stays and that code remains available under MIT from its source. One person wrote every commit here, so the rest can be relicensed without asking anyone.
- **What none of this proves.** The table reports what the texts say, not whether a court would enforce them.

## Evaluate Blood as a native producer

- [ ] **Decide whether bindings should accept a [Blood](https://github.com/anomalyco/blood/tree/f88be25) library beside a Rust one.** Agent proposal. The [HLD](HLD.md) names Rust and JavaScript, so admitting another producer needs the maintainer's ruling. Blood is a pre-alpha compiled language (MIT, read 2026-12-23, nothing run). It builds C dynamic and static libraries with a generated header, and WebAssembly. Its [boundary guide](https://github.com/anomalyco/blood/blob/f88be25/docs/guide/ffi.md) names no Node-API or Bun binding.
  - **Mechanism to handle.** An exported function cannot declare a typed failure. A trap inside a native library returns zero, and the caller must read `blood_last_trap_code()` "immediately on the same thread". A lost check turns a crash into the answer 0, the case [callbacks](docs/boundary.md#native-calls-to-js) already exclude because a fabricated zero can be a valid answer. Its [SQLite library](https://github.com/anomalyco/blood/blob/f88be25/pkg/bsqlite/README.md) shows a producer-side fix: success returns 1, errors are negative, zero always means a trap, and the caller must "never retry an uncertain write". On WebAssembly the same guide says to discard the instance after a trap.
  - **Other rules a binding would carry.** Each native thread enters and leaves through `blood_thread_enter()` and `blood_thread_leave()`. A null pointer with a nonzero length traps. Mutable buffers must not overlap. No slice can be returned, so results go into a caller's buffer. The library must stay loaded until its handles and threads finish.
  - **A shipped wrapper to compare with.** Blood's [Swift generator](https://github.com/anomalyco/blood/blob/f78482c/tools/blood-swift/README.md) reads the trap flag on the same thread after every call, "before any zero sentinel is decoded". A throwing function reports the trap. A function with no error channel stops the process "instead of returning the sentinel". It compares each declared symbol, field, enum value and size check with the header the compiler wrote, and refuses an unknown export. A JavaScript wrapper can always throw, so the stop is needed only where a caller was promised that a call cannot fail.
  - **Variants.** Accept any C header and treat the trap check as a producer fact, which serves every C producer. Add a Blood adapter that reads the code on the calling thread before the result is delivered. Stay with Rust and take only the convention that zero is never a success for exports returning a status.
  - **Objection.** The language breaks its own source before 1.0 and its security policy says its ownership checker "still accepts some unsafe programs". No current caller needs it.
  - **Proves it.** A trap planted after entry must reach the caller as an outcome-unknown error on Bun, Node and Deno, never as a value, with the next call on that thread unaffected. Closes on the ruling, or when a caller with a Blood library appears.
