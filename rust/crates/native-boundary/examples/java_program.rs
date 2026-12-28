//! A Rust program that starts Java and calls functions written there. `scripts/check-java.ts` runs
//! it with the home of a Java and the class path.
#![allow(missing_docs)] // Names that explain themselves stay readable here.

use std::{
    path::Path,
    sync::{Mutex, mpsc},
    thread,
};

use native_boundary::calls::{self, Callback, Cancellation, java::Machine};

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

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let [home, class_path] = &arguments[..] else {
        return Err("Pass the home of a Java and a class path.".into());
    };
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

    let translator = arriving.recv().map_err(|error| error.to_string())?;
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
