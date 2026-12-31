# Generate TypeScript from Rust

The [README](../README.md#generate-typescript-from-rust) shows the derive and the export.

## Move from `ts-rs`

Replace the dependency with `native-boundary` and its feature `types`, and `ts_rs` in the code with `native_boundary::types`. The derive, `#[ts(..)]` attributes, `TS_RS_*` variables and `*-impl` features keep their names.

**From `ts-rs` 11** also take what version 12 changed there:

| 11 | 12 and here |
|---|---|
| `T::decl()`, `T::export_all()`, `T::export_to_string()` and the like take nothing. | They take a configuration: `T::decl(&Config::from_env())`. So do the methods of an `impl TS` of your own. |
| `T::export_all_to(dir)` | `T::export_all(&Config::from_env().with_out_dir(dir))` |
| A map is `{ [key in string]?: V }`. | It is `{ [key in string]: V }`, unless an enum is the key. `TS_RS_USE_V11_HASHMAP=1` keeps the old form. |
| A struct without fields is `Record<string, never>`. | It is `Record<symbol, never>`. |

Expect these differences from version 12:

| `ts-rs` 12 | Here |
|---|---|
| `#[ts(crate = "renamed")]` names the crate. | It names the path that holds `TS`, `renamed::types`. |
| A Cargo feature decides whether Serde attributes count, so another crate in the build can change your names. | Serde attributes always count. |
| Two imports with one name in one file: the second is lost and its field takes the wrong type. | The second gets an alias, `Status as Status2`. |
| Two types exported to one file under one name: one of them is lost. | The export fails and names both the file and the type. |
| A type that cannot be exported leaves the tree half written. | Nothing is written until the whole tree is rendered. Unchanged files are not touched. |
| A quote or backslash in a renamed variant or field prints broken TypeScript. | It is escaped. |
| A type called `yield` or `null` prints broken TypeScript, and an imported `Promise` hides the global one. | The export refuses the first and gives the second an alias. |
| A type of your own called `Option` or `String` beside the derive does not compile. | The derive writes every name in full. |
| `Duration`, `SystemTime`, `VecDeque`, `RangeFrom` and the like need a type of your own. | They have one, as Serde writes them. |
| One Serde attribute it does not know, such as `deserialize_with`, cancels every attribute in the same `#[serde(..)]` list. | The others still count. |
| BSON's `ObjectId` is a `string`, `PhantomData<T>` a `T`, and a `sync::Weak<T>` is never null. | They are what Serde writes: `{ $oid: string }`, `null` and `T \| null`. |
| `rename(serialize = "a", deserialize = "b")` is ignored. | The name Rust writes is used, or [either one by direction](#declare-each-direction). |

The first line of each file differs too, so update any check that looks for the old banner. Files of deleted types stay on disk until you remove them. Check the dependency versions behind each feature. For example, `jiff-impl` targets Jiff 1 (`ZonedDateTime`) and `bson-uuid-impl` targets BSON 3. Cargo treats a type from a different major release as a different type.

## List the values of an enum

`WireValues` accepts enums without fields. It runs your real `Serialize`, so the list holds what Rust writes, in declaration order. It refuses two variants with one spelling and a union that disagrees with the list. A `#[serde(alias)]` is read but never written, so it is not in the list. For a field that must keep unknown strings, use the list to recognize known values and leave the rest as they are.

## Declare each direction

Rust often accepts less than it writes: it fills a missing field with a default, omits an empty one or reads another name. One type cannot describe both, so ask for the direction you need and give each its own folder.

```rust
use native_boundary::types::{Config, Direction, TS};

#[derive(serde::Serialize, serde::Deserialize, TS)]
struct Command {
    limit: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tags: Vec<String>,
}

let cfg = Config::from_env();
// What JavaScript may send: { limit?: number | null, tags?: ReadonlyArray<string> }
Command::export_all(&cfg.clone().with_out_dir("bindings/into").with_direction(Direction::IntoRust))?;
// What JavaScript receives: { limit: number | null, tags?: Array<string> }
Command::export_all(&cfg.with_out_dir("bindings/from").with_direction(Direction::FromRust))?;
```

Without a direction you get the declaration `ts-rs` prints. With one, Serde alone decides what can be missing, so `#[ts(optional)]` has no effect.

The derive cannot look inside `with`, `serialize_with`, `deserialize_with`, `into`, `from` or `try_from`. Exporting the affected direction fails and names the field until you say what crosses, for example `#[ts(type(deserialize = "string | null"))]`. The other direction still exports. A hand-written `Serialize` or `Deserialize` is invisible to the derive and gets no such error, so describe that type with `#[ts(as = "..")]`.
