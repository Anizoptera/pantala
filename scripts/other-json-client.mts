// A service whose JSON another library reads and writes gives the same answers and keeps the same rules.
import { strict as assert } from "node:assert";
import { openService } from "@anizoptera/pantala/binding";
import type { Binding } from "@anizoptera/pantala/binding";
import { checkJsonValues } from "./every-value.mts";
// @ts-ignore The import exists only there.
import type { Carrier, OtherJson } from "./otherJson.ts";

type Parcel = Parameters<OtherJson["sameParcel"]>[0];

const carrier = (): Carrier => ({ carry: async (given) => ({ ...given, note: given.note + "+" }) });

export async function checkOtherJson(binding: Binding<OtherJson>, direct: boolean) {
  const opened = await openService(binding);
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  const service = opened.value;
  await checkJsonValues(service, direct);
  const forms = service.allForms();
  assert(service.isAllForms(forms));
  assert(!service.isAllForms({ ...forms, letter: "x" }));

  const small = { bytes: Uint8Array.of(0, 255), large: 2n ** 64n - 1n, numbers: [0.1, null] };
  const parcel: Parcel = {
    ...small,
    inside: { ...small, bytes: new Uint8Array(20_000).fill(7), inside: null, note: 'é\u0000"\\' },
    note: "",
  };
  assert.deepEqual(service.sameParcel(parcel), parcel);
  assert.deepEqual(service.lose(parcel), { ok: false, error: { reason: "lost", parcel } });
  const each: Parcel[] = [];
  for await (const one of service.each([parcel, parcel])) each.push(one);
  assert.deepEqual(each, [parcel, parcel]);
  const wrapped = await service.wrap(parcel, async (given, times) => {
    assert.deepEqual([given, times], [parcel, 1]);
    return { ...given, note: "wrapped" };
  });
  assert.deepEqual(wrapped, { ok: true, value: { ...parcel, note: "wrapped" } });

  const stamps = service.stamps(3);
  assert.equal(service.sum([...stamps, stamps[2]!]), 5);
  for (const stamp of stamps) stamp.close();
  assert.throws(() => service.sum(stamps), { effect: "none", message: /closed/ });

  // The answer is lost, never rounded and never a record the types do not name.
  for (const negative of [false, true])
    assert.throws(() => service.tooLarge(negative), {
      effect: "uncertain",
      message: /9007199254740993 is too large for a number/,
    });

  // The type for JSON that nobody reads belongs to the library that this service uses.
  assert.deepEqual(service.unread({ a: [1, "é"], b: null }), { a: [1, "é"], b: null });
  // Only the writer of serde_json accepts its raw JSON, so this shows which one each way out takes.
  const refusedRaw = { effect: "uncertain", message: /only the library of \$serde_json::/ };
  assert.throws(() => service.raw(), refusedRaw);
  assert.throws(() => service.rawError(), refusedRaw);
  await assert.rejects(service.rawLater(), refusedRaw);
  await assert.rejects(service.rawItems().next(), refusedRaw);
  const asked = await service.rawAsked(async () => assert.fail("called without its argument"));
  assert(!asked.ok);
  assert.match(asked.error, refusedRaw.message);

  // The library reads a refused request twice, so Rust lets go of the first object twice.
  const [refused, used] = [carrier(), carrier()];
  await assert.rejects(service.send(refused, parcel, 256), { effect: "none" });
  const carried = await service.send(used, parcel, 2);
  assert.deepEqual(carried, { ok: true, value: { ...parcel, note: "++" } });
  service.close();
}
