//! A library that Java loads and that uses classes of the program without being handed them.

use native_boundary::calls::{self, java};

#[java::class("check.OnlyForRust")]
trait OnlyForRust {
    fn greet(name: &str) -> java::Result<String>;
}

#[java::class("java.util.Locale")]
trait Locale {
    #[java(field)]
    #[expect(non_snake_case, reason = "Java writes it so")]
    fn ROOT() -> java::Result<Locale>;
    fn get_language(&self) -> java::Result<String>;
}

fn greeting(name: &str) -> Result<String, String> {
    let greeted = || Ok(OnlyForRust::greet(name)? + &Locale::ROOT()?.get_language()?);
    greeted().map_err(|failed: java::Failed| failed.to_string())
}

#[calls::export]
pub mod class_users {
    pub fn greet(name: String) -> Result<String, String> {
        super::greeting(&name)
    }

    /// On a thread of Rust, where the system would look among its own classes alone.
    pub async fn greet_later(name: String) -> Result<String, String> {
        super::greeting(&name)
    }
}
