//! A module, a trait and a type that `macro_rules!` writes. Each kind of fragment arrives as the compiler hands it over.
#![allow(missing_docs)]

use std::sync::Arc;

use native_boundary::{
    calls::{self, Callback, CallbackFailed, Stream},
    types::{Config, TS},
};

macro_rules! written {
    (
        $visible:vis $name:ident, $asked:ident, $listed:ident, $object:ty, $text:ty, $lent:ty, $number:ty, $maybe:ty,
        $stream:ty, $back:ty, $given:ty, $answer:ty, $sum:expr, $minus:expr, $path:path, $low:literal, $condition:meta,
        $body:block, $($item:item)*
    ) => {
        #[calls::implemented_by_caller]
        $visible trait $asked: Send + Sync {
            fn ask(&self, wanted: [u8; $sum * 2]) -> Result<$text, CallbackFailed>;
            #[cfg(not($condition))]
            fn absent(&self);
            fn own(&self) -> usize {
                $sum * 2
            }
        }

        #[derive(TS)]
        $visible struct $listed<T> {
            $visible list: [$number; $sum * 2],
            $visible many: Vec<T>,
        }

        #[calls::export(limit = $sum * 2)]
        $visible mod $name {
            use super::*;

            $visible struct Counter(pub u32);

            impl $object {
                $visible fn value(&self) -> $number {
                    self.0
                }
            }

            $visible fn open(from: $lent) -> $object {
                Counter(from.len() as u32)
            }

            $visible fn text(value: $text) -> $text {
                value
            }

            $visible fn maybe(value: Option<$number>) -> $maybe {
                value.map(Counter)
            }

            $visible fn stream() -> $stream {
                Stream::from_iterator([$low].into_iter())
            }

            $visible async fn back(call: $back, object: $given) -> $answer {
                object.ask([0; $sum * 2]).map_err(|error| error.to_string())?;
                call.request((1,)).await.map_err(|error| error.to_string())
            }

            #[cfg($condition)]
            $visible fn sum(value: [u8; $sum * 2]) -> $number {
                value.len() as u32 + $sum * 2
            }

            #[cfg(not($condition))]
            $visible fn absent() {}

            $visible fn square() -> i32 {
                $minus.pow(2)
            }

            $visible fn joined() -> String {
                $path("a")
            }

            $visible fn body() -> $number $body

            $($item)*
        }
    };
}

written!(
    pub filled, Asked, Listed, Counter, String, &str, u32, Option<Counter>, Stream<u32>, Callback<(u32,), u32>,
    Arc<dyn Asked>, Result<u32, String>, 1 + 2, -3i32, String::from, 7, all(), { 5 },
    pub fn passed(value: u32) -> u32 { value }
);

struct Own;
impl Asked for Own {
    fn ask(&self, _: [u8; 6]) -> Result<String, CallbackFailed> {
        Ok(String::new())
    }
}

#[test]
fn an_operator_stays_with_its_operand() {
    assert_eq!(filled::sum([0; 6]), 12);
    assert_eq!(filled::square(), 9);
    assert_eq!(Own.own(), 6);
}

#[test]
fn an_array_keeps_its_length() {
    let list = <Listed<bool> as TS>::inline(&Config::new());
    assert_eq!(list.matches("number").count(), 6, "{list}");
}
