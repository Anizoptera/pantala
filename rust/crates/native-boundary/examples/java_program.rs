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

use native_boundary::calls::{self, Callback, CallbackFailed, Cancellation, java::Machine};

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
/// out what is left. It hears that this is too late, and the program goes on.
fn ends_with_a_call(translator: Arc<Translator>) -> Result<(), String> {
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
    let threads = |translator: &Translator| translator.call(("threads".into(), 1)).ok();
    let before = threads(&translator);
    let (sender, last) = mpsc::channel();
    let ending = translator.clone();
    thread::spawn(move || {
        // Dropped after everything the first call leaves with this thread.
        BUFFER.set(Some(Buffer(ending.clone(), sender)));
        assert_eq!(ending.call(("on".into(), 1)).as_deref().ok(), Some("ON"));
    })
    .join()
    .map_err(|_| "the thread failed")?;
    let refused = last.recv().map_err(|error| error.to_string())?;
    assert!(refused.is_err_and(|why| why.to_string().contains("ending")));
    assert_eq!(
        threads(&translator),
        before,
        "Java kept a thread that ended"
    );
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
            } else if started.elapsed() > Duration::from_mins(1) {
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
    println!("PASSED Rust starts Java");
    Ok(())
}
