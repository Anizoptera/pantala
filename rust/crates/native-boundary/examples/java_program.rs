//! A Rust program that starts Java and calls functions written there. `scripts/check-java.ts` runs
//! it with the home of a Java and the class path.
#![allow(missing_docs)] // Names that explain themselves stay readable here.

use std::{
    cell::RefCell,
    path::Path,
    process::{self, Command},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};

use native_boundary::calls::{
    self, Callback, CallbackFailed, Cancellation,
    java::{self, Class, Machine, Object},
};

type Translator = Callback<(String, u32), String>;

static ARRIVING: Mutex<Option<mpsc::Sender<Translator>>> = Mutex::new(None);

#[calls::export]
pub mod phrase_book {
    use super::{ARRIVING, Callback, Cancellation, Translator};

    /// Rust may call the function for as long as this goes on.
    pub async fn translate_with(
        translator: Callback<(String, u32), String>,
        ended: Cancellation,
    ) -> Result<(), String> {
        let translator: Translator = translator;
        let arriving = ARRIVING.lock().map_err(|_| "the program failed")?.take();
        arriving
            .and_then(|program| program.send(translator).ok())
            .ok_or("nobody asked for a translator")?;
        ended.requested().await;
        Ok(())
    }
}

/// A class of the program, which Rust uses without being handed anything.
#[java::class("hosted.Held")]
trait Held {
    #[java(field)]
    #[expect(non_snake_case, reason = "Java writes it so")]
    fn GREETING() -> java::Result<String>;
    #[java(field)]
    fn made() -> java::Result<i32>;
    #[java(field)]
    fn count(&self) -> java::Result<i64>;
    #[java(new)]
    fn new(count: i64) -> java::Result<Held>;
    fn or_null(some: bool) -> java::Result<Option<Held>>;
    #[java(name = "orNull")]
    fn or_fail(some: bool) -> java::Result<Held>;
    #[expect(clippy::too_many_arguments, reason = "one of each")]
    fn every(
        &self,
        truth: bool,
        one: i8,
        letter: u16,
        two: i16,
        four: i32,
        eight: i64,
        half: f32,
        whole: f64,
    ) -> java::Result<String>;
    fn not(&self, value: bool) -> java::Result<bool>;
    #[java(name = "less")]
    fn less_byte(&self, value: i8) -> java::Result<i8>;
    #[java(name = "less")]
    fn less_short(&self, value: i16) -> java::Result<i16>;
    fn next(&self, value: u16) -> java::Result<u16>;
    #[java(name = "half")]
    fn half_short(&self, value: f32) -> java::Result<f32>;
    fn half(&self, value: f64) -> java::Result<f64>;
    fn reversed(&self, bytes: &[u8]) -> java::Result<Vec<u8>>;
    fn doubled(&self, numbers: Option<&[i64]>) -> java::Result<Option<Vec<i64>>>;
    fn split(&self, text: &str) -> java::Result<Vec<String>>;
    fn total(&self, others: &[Held], words: &[&str]) -> java::Result<i32>;
    fn twice(&self) -> java::Result<Vec<Held>>;
    fn add(&self, other: &Held) -> java::Result<()>;
}

#[java::class("java.util.ArrayList")]
trait ArrayList {
    #[java(new)]
    fn new() -> java::Result<ArrayList>;
    fn add(&self, value: Option<&Object>) -> java::Result<bool>;
    fn get(&self, index: i32) -> java::Result<Option<Object>>;
}

#[java::class("java.lang.CharSequence")]
trait CharSequence {
    fn length(&self) -> java::Result<i32>;
}

/// A text by its letters, also one that Rust cannot hold.
#[java::class("java.lang.String")]
trait Letters {
    fn value_of(letter: u16) -> java::Result<Letters>;
    fn to_char_array(&self) -> java::Result<Vec<u16>>;
}

#[java::class("java.lang.IndexOutOfBoundsException")]
trait OutOfBounds {}

/// As if the program were built against another version of the class.
#[java::class("hosted.Held")]
trait OtherHeld {
    #[java(field)]
    fn made() -> java::Result<i32>;
    #[java(name = "orNull")]
    fn renamed(some: i32) -> java::Result<Option<OtherHeld>>;
    fn vanished(&self) -> java::Result<()>;
}

#[java::class("hosted.Nowhere")]
trait Nowhere {
    fn vanished() -> java::Result<()>;
}

fn call_classes() -> java::Result<()> {
    // One of another version is refused whole, and says all that is wrong with it.
    let refused = OtherHeld::made().unwrap_err();
    assert!(!refused.ran());
    for part in [
        "static method orNull (I)Lhosted/Held;",
        "method vanished ()V",
    ] {
        assert!(refused.to_string().contains(part), "{refused}");
    }
    assert!(!refused.to_string().contains("made"), "{refused}");
    let missing = Nowhere::vanished().unwrap_err();
    assert!(
        !missing.ran() && missing.to_string().contains("hosted.Nowhere"),
        "{missing}"
    );

    Held::check()?;
    assert_eq!(Held::GREETING()?, "hé😀");
    let held = Held::new(20)?;
    let one = Held::or_fail(true)?;
    assert_eq!(Held::made()?, 2);
    assert!(Held::or_null(false)?.is_none() && Held::or_null(true)?.is_some());
    let null = Held::or_fail(false).unwrap_err();
    assert!(
        null.ran() && null.to_string().contains("answered null"),
        "{null}"
    );
    let every = held.every(true, -1, 0xe9, -2, i32::MIN, i64::MAX, 0.5, -0.25)?;
    assert_eq!(
        every,
        "true -1 é -2 -2147483648 9223372036854775807 0.5 -0.25"
    );
    // Rust cannot hold half of a surrogate pair, and a replacement would pass for the answer.
    let half = held.every(true, 0, 0xd83d, 0, 0, 0, 0.0, 0.0).unwrap_err();
    assert!(
        half.ran() && half.to_string().contains("surrogate"),
        "{half}"
    );
    assert_eq!(Letters::value_of(0xd83d)?.to_char_array()?, [0xd83d]);
    assert!(held.not(false)? && !held.not(true)?);
    assert_eq!(
        (held.less_byte(-127)?, held.less_short(-32_767)?),
        (i8::MIN, i16::MIN)
    );
    assert_eq!(
        (held.next(0xfffe)?, held.half_short(0.5)?, held.half(-3.0)?),
        (0xffff, 0.25, -1.5)
    );
    assert_eq!(held.reversed(&[1, 128, 255])?, [255, 128, 1]);
    assert!(held.reversed(&[])?.is_empty());
    assert_eq!(held.doubled(Some(&[1, -1 << 40]))?, Some(vec![2, -1 << 41]));
    assert_eq!(held.doubled(None)?, None);
    // More than a frame of Java holds.
    let words: Vec<String> = (0..5_000).map(|word| format!("ü{word}")).collect();
    assert_eq!(held.split(&words.join(" "))?, words);
    held.add(&one)?;
    let all = held.twice()?;
    assert_eq!((held.count()?, all[1].count()?), (21, 21));
    assert_eq!(held.total(&all, &["a", "b"])?, 44);

    // What a method threw can be told apart, and Java works on.
    let thrown = Held::new(-1).unwrap_err();
    assert!(
        thrown.ran() && thrown.to_string().contains("fewer than nöne"),
        "{thrown}"
    );
    let list = ArrayList::new()?;
    assert!(list.add(Some(&Object::from_text("wörd")?))? && list.add(None)?);
    let beyond = list.get(9).unwrap_err();
    let thrown = beyond.thrown().expect("Java threw");
    assert!(thrown.cast::<OutOfBounds>().is_ok() && thrown.cast::<Held>().is_err());
    let word = list.get(0)?.expect("a text");
    assert_eq!(
        (
            word.text()?.as_str(),
            word.cast::<CharSequence>()?.length()?
        ),
        ("wörd", 4)
    );
    assert!(list.get(1)?.is_none());

    // Threads Java has never seen use one object, and drop it.
    let failed = thread::scope(|scope| {
        let threads: Vec<_> = (0..8)
            .map(|number| {
                let held = held.clone();
                scope.spawn(move || {
                    (0..500).try_for_each(|turn| {
                        let made = Held::new(number * turn)?;
                        assert_eq!(made.count()?, number * turn);
                        assert_eq!(held.half(4.0)?, 2.0);
                        Ok(())
                    })
                })
            })
            .collect();
        threads
            .into_iter()
            .find_map(|it| it.join().expect("a thread failed").err())
    });
    failed.map_or(Ok(()), Err)
}

/// A thread Java met ends the program while Java starts threads and collects. Windows then stops all
/// other threads first, so nobody would answer if that thread still asked Java for anything.
fn leave(home: &Path, class_path: &str) -> Result<(), String> {
    let (sender, arriving) = mpsc::channel();
    *ARRIVING.lock().map_err(|_| "poisoned")? = Some(sender);
    let option = format!("-Djava.class.path={class_path}");
    let java = Machine::start(home, &[&option], &[phrase_book::JAVA])?;
    java.main("hosted.Program", &["translate"])?;
    java.main("hosted.Program", &["busy"])?;
    let translator = arriving.recv().map_err(|error| error.to_string())?;
    let leaving = thread::spawn(move || {
        assert_eq!(
            translator.call(("on".into(), 1)).as_deref().ok(),
            Some("ON")
        );
        process::exit(LEFT);
    });
    Err(format!("The program went on: {:?}", leaving.join()))
}

/// A thread can call Java for the last time while it ends, as a buffer of its log does when it writes
/// out what is left. Systems clear a thread in different orders, so Java answers or the thread hears that
/// this is too late. The program goes on either way.
fn ends_with_a_call(ending: Arc<Translator>) -> Result<(), String> {
    struct Buffer(
        Arc<Translator>,
        mpsc::Sender<Result<String, CallbackFailed>>,
    );
    impl Drop for Buffer {
        fn drop(&mut self) {
            let _ = self.1.send(self.0.call(("last".into(), 1)));
        }
    }
    thread_local!(static BUFFER: RefCell<Option<Buffer>> = const { RefCell::new(None) });
    let (sender, last) = mpsc::channel();
    thread::spawn(move || {
        // Made first, so most systems drop it after everything a call leaves with this thread.
        BUFFER.set(Some(Buffer(ending.clone(), sender)));
        assert_eq!(ending.call(("on".into(), 1)).as_deref().ok(), Some("ON"));
    })
    .join()
    .map_err(|_| "the thread failed")?;
    match last.recv().map_err(|error| error.to_string())? {
        Ok(answer) => assert_eq!(answer, "LAST"),
        Err(refused) => assert!(refused.to_string().contains("ending"), "{refused}"),
    }
    Ok(())
}

const LEFT: i32 = 7;

/// One such program in 25 stood still, so it takes many to see it.
fn leave_many_times(home: &str, class_path: &str) -> Result<(), String> {
    let itself = std::env::current_exe().map_err(|error| error.to_string())?;
    for _ in 0..4 {
        let programs: Result<Vec<_>, _> = (0..6)
            .map(|_| {
                Command::new(&itself)
                    .args([home, class_path, "leave"])
                    .spawn()
            })
            .collect();
        let mut programs = programs.map_err(|error| error.to_string())?;
        let started = Instant::now();
        while let Some(program) = programs.last_mut() {
            if let Some(status) = program.try_wait().map_err(|error| error.to_string())? {
                assert_eq!(status.code(), Some(LEFT), "{status}");
                programs.pop();
            } else if started.elapsed() > Duration::from_secs(60) {
                for program in &mut programs {
                    let _ = program.kill();
                }
                return Err("A program that a thread of Rust ends stands still.".into());
            } else {
                thread::sleep(Duration::from_millis(5));
            }
        }
    }
    Ok(())
}

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let (home, class_path) = match &arguments[..] {
        [home, class_path] => (home, class_path),
        [home, class_path, _] => return leave(Path::new(home), class_path),
        _ => return Err("Pass the home of a Java and a class path.".into()),
    };
    leave_many_times(home, class_path)?;
    let home = Path::new(home);
    let early = Held::made().unwrap_err();
    assert!(
        !early.ran() && early.to_string().contains("has not met Java"),
        "{early}"
    );
    let missing = Machine::start(Path::new("nowhere"), &[], &[]).err();
    assert!(missing.is_some_and(|why| why.contains("no Java")));
    let (sender, arriving) = mpsc::channel();
    *ARRIVING.lock().map_err(|_| "poisoned")? = Some(sender);

    let options = [&format!("-Djava.class.path={class_path}"), "-Xcheck:jni"];
    let java = Machine::start(home, &options, &[phrase_book::JAVA])?;
    // Only one can be started.
    assert!(Machine::start(home, &[], &[]).is_err());
    let unknown = java.main("hosted.Nobody", &[]).unwrap_err();
    assert!(unknown.contains("Nobody"), "{unknown}");
    let thrown = java
        .main("hosted.Program", &["fail", "wörld 😀"])
        .unwrap_err();
    assert!(thrown.contains("wörld 😀"), "{thrown}");
    call_classes().map_err(|failed| failed.to_string())?;
    let held = Held::new(1).map_err(|failed| failed.to_string())?;
    java.main("hosted.Program", &["translate"])?;

    let translator = Arc::new(arriving.recv().map_err(|error| error.to_string())?);
    let ask = |text: &str, times| translator.call((text.into(), times));
    // On the thread that started Java, and on threads Java has never seen.
    assert_eq!(ask("hé😀", 2).as_deref().ok(), Some("HÉ😀HÉ😀"));
    thread::scope(|scope| {
        for number in 0..8 {
            scope.spawn(move || {
                for turn in 0..200 {
                    let text = format!("thread {number} turn {turn} ");
                    assert_eq!(ask(&text, 1).ok(), Some(text.to_uppercase()));
                }
            });
        }
    });
    ends_with_a_call(translator.clone())?;
    let failed = ask("refuse", 1).unwrap_err().to_string();
    assert!(failed.contains("no word for it"), "{failed}");
    assert_eq!(ask("on", 1).as_deref().ok(), Some("ON"));
    for (command, reason) in [("end", "no answer"), ("close", "closed")] {
        java.main("hosted.Program", &[command])?;
        let gone = ask("late", 1).unwrap_err().to_string();
        assert!(gone.contains(reason), "{gone}");
    }
    java.end();
    assert!(ask("later", 1).is_err());
    assert!(java.main("hosted.Program", &[]).is_err());
    assert!(held.count().is_err_and(|late| !late.ran()));
    drop(held);
    println!("PASSED Rust starts Java");
    Ok(())
}
