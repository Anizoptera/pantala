//! Work, objects and streams that count themselves. A test starts and ends them in any order and
//! then asks what is left.
#![forbid(unsafe_code)] // A crate with this rule must still be able to export.

use native_boundary::calls::{CallbackFailed, Held};

// An owned value needs a port even when the host forbids a reply worker.
#[native_boundary::calls::export]
pub mod labels {
    pub struct Label(String);

    pub fn label(text: String) -> Label {
        Label(text)
    }

    impl Label {
        pub fn text(&self) -> String {
            self.0.clone()
        }
    }
}

/// Gives advice for as long as Rust wants some.
#[native_boundary::calls::implemented_by_caller]
#[async_trait::async_trait]
pub trait Adviser: Send + Sync {
    /// One that `waits` answers only once nobody waits for it any more.
    async fn advise(
        &self,
        thing: Held<life_cycles::Thing>,
        waits: bool,
    ) -> Result<u32, CallbackFailed>;
}

#[native_boundary::calls::export(limit = 3)]
pub mod life_cycles {
    use std::{
        collections::HashMap,
        sync::{
            Arc, LazyLock, Mutex,
            atomic::{AtomicU32, Ordering::SeqCst},
        },
    };

    use native_boundary::calls::{Callback, Cancellation, Held, Stream};

    use super::Adviser;

    static RUNS: LazyLock<Mutex<HashMap<u32, u32>>> = LazyLock::new(Mutex::default);
    static INSIDE: AtomicU32 = AtomicU32::new(0);
    static MOST_INSIDE: AtomicU32 = AtomicU32::new(0);
    static THINGS: AtomicU32 = AtomicU32::new(0);

    /// One running function.
    struct Inside;

    impl Inside {
        fn enter(number: u32) -> Self {
            *RUNS
                .lock()
                .expect("no panic holds it")
                .entry(number)
                .or_default() += 1;
            MOST_INSIDE.fetch_max(INSIDE.fetch_add(1, SeqCst) + 1, SeqCst);
            Self
        }
    }

    impl Drop for Inside {
        fn drop(&mut self) {
            INSIDE.fetch_sub(1, SeqCst);
        }
    }

    pub struct Thing {
        number: u32,
    }

    impl Thing {
        pub fn number(&self) -> u32 {
            self.number
        }

        pub async fn number_later(&self) -> u32 {
            self.number
        }
    }

    impl Drop for Thing {
        fn drop(&mut self) {
            THINGS.fetch_sub(1, SeqCst);
        }
    }

    fn thing(number: u32) -> Held<Thing> {
        THINGS.fetch_add(1, SeqCst);
        Held::new(Thing { number })
    }

    /// Asks as often as told, each time with a new thing, and answers with things. Every third one
    /// computes for a moment where nothing can stop it.
    pub async fn work(
        number: u32,
        turns: u32,
        ask: Callback<(Held<Thing>,), u32>,
    ) -> Result<Vec<Held<Thing>>, Held<Thing>> {
        let _inside = Inside::enter(number);
        for _ in 0..turns {
            if ask.request((thing(number),)).await.is_err() {
                return Err(thing(number));
            }
        }
        #[cfg(not(target_family = "wasm"))]
        if number.is_multiple_of(3) {
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        Ok((0..3).map(|_| thing(number)).collect())
    }

    // A cooperative producer needs no JS callback to wake itself. Its sibling
    // must reach JS while this one is still inside, even on a single thread.
    pub async fn advance(number: u32, turns: u32) {
        let _inside = Inside::enter(number);
        let mut left = turns;
        std::future::poll_fn(|context| {
            if left == 0 {
                return std::task::Poll::Ready(());
            }
            left -= 1;
            context.waker().wake_by_ref();
            std::task::Poll::Pending
        })
        .await;
    }

    /// Waits to be cancelled and then still answers.
    pub async fn work_until_stopped(number: u32, stop: Cancellation) -> Held<Thing> {
        let _inside = Inside::enter(number);
        stop.requested().await;
        thing(number)
    }

    pub fn make(number: u32) -> Held<Thing> {
        thing(number)
    }

    /// Uses what it was given and what JavaScript gives back, whatever became of them there.
    pub async fn swap(
        given: Held<Thing>,
        trade: Callback<(Held<Thing>,), Held<Thing>>,
    ) -> Result<u32, String> {
        let offered = thing(given.number + 1);
        let back = trade.request((offered,)).await;
        back.map(|back| back.number - given.number)
            .map_err(|error| error.to_string())
    }

    /// Keeps an object of its caller. It counts as a thing itself.
    pub struct Advised {
        adviser: Arc<dyn Adviser>,
        _counted: Held<Thing>,
    }

    pub fn engage(number: u32, adviser: Arc<dyn Adviser>) -> Advised {
        Advised {
            adviser,
            _counted: thing(number),
        }
    }

    impl Advised {
        /// Asks twice and takes the first advice. Nobody hears the second.
        pub async fn first_advice(&self, number: u32) -> Result<u32, String> {
            let _inside = Inside::enter(number);
            let mut patient = self.adviser.advise(thing(number), true);
            let mut prompt = self.adviser.advise(thing(number), false);
            std::future::poll_fn(|context| match patient.as_mut().poll(context) {
                std::task::Poll::Pending => prompt.as_mut().poll(context),
                ready => ready,
            })
            .await
            .map_err(|failed| failed.to_string())
        }
    }

    pub fn things(count: u32) -> Stream<Held<Thing>> {
        Stream::from_iterator((0..count).map(thing))
    }

    /// How often this one ran.
    pub fn runs(number: u32) -> u32 {
        let runs = RUNS.lock().expect("no panic holds it");
        runs.get(&number).copied().unwrap_or_default()
    }

    /// Functions running now, things alive now and the most functions that ever ran at once.
    pub fn left() -> [u32; 3] {
        [&INSIDE, &THINGS, &MOST_INSIDE].map(|count| count.load(SeqCst))
    }
}
