//! Java classes that Rust calls without being handed anything.
//!
//! The types of a declared method spell its descriptor, which also picks the overload. The first use
//! of a class looks up everything declared of it at once, so one of another version is refused before
//! any of its methods ran.

use std::{
    ffi::{CString, c_void},
    fmt,
    ptr::null_mut,
    sync::{Arc, OnceLock},
};

use jni_sys::{JNI_OK, JNIEnv, JavaVM, jobject, jvalue};

use super::environment;

/// Why a call into Java has no answer.
#[derive(Clone)]
pub struct Failed {
    text: String,
    ran: bool,
    thrown: Option<Object>,
}

/// What every declared method returns, because any Java method can throw.
pub type Result<T> = std::result::Result<T, Failed>;

impl Failed {
    pub(super) fn before(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            ran: false,
            thrown: None,
        }
    }

    /// Whether the method started, so that it may have taken effect.
    #[must_use]
    pub const fn ran(&self) -> bool {
        self.ran
    }

    /// What the method threw. [`Object::cast`] tells its class.
    #[must_use]
    pub const fn thrown(&self) -> Option<&Object> {
        self.thrown.as_ref()
    }
}

impl fmt::Display for Failed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.text)
    }
}

impl fmt::Debug for Failed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} (ran: {})", self.text, self.ran)
    }
}

impl std::error::Error for Failed {}

/// The machine this library or program lives in, and the loader that finds the program's classes. A
/// thread of Rust would only find those of the system on Android.
struct Home {
    vm: *mut JavaVM,
    /// Null for the one of the system.
    loader: jobject,
}

// SAFETY: the machine outlives the library, and a global reference is valid on every thread.
unsafe impl Send for Home {}
// SAFETY: as above.
unsafe impl Sync for Home {}

static HOME: OnceLock<Home> = OnceLock::new();

/// Note a machine that nobody told the loader of.
#[cfg(any(windows, all(unix, not(target_os = "android"))))]
pub(super) fn started(vm: *mut JavaVM) {
    let _ = HOME.set(Home {
        vm,
        loader: null_mut(),
    });
}

/// Note the machine that called, once. `entry` is an object of a class of the program.
///
/// # Safety
/// Both come from the machine on this thread.
pub(super) unsafe fn arrived(env: *mut JNIEnv, entry: jobject) {
    if HOME.get().is_some() {
        return;
    }
    let java = Java(env);
    // SAFETY: the caller promised both.
    let home = unsafe {
        let mut vm = null_mut();
        if ((**env).v1_6.GetJavaVM)(env, &raw mut vm) != JNI_OK {
            return;
        }
        let class = ((**env).v1_6.GetObjectClass)(env, entry);
        let kind = ((**env).v1_6.GetObjectClass)(env, class);
        let loader = java
            .method(kind, c"getClassLoader", c"()Ljava/lang/ClassLoader;")
            .and_then(|method| java.object(class, method, &[]));
        // Null is the loader of the system.
        let loader = loader.unwrap_or(null_mut());
        Home {
            vm,
            loader: ((**env).v1_6.NewGlobalRef)(env, loader),
        }
    };
    let _ = HOME.set(home);
}

/// Run this with Java on this thread. What it leaves behind there is freed.
fn with<T>(work: impl FnOnce(&Java) -> Result<T>) -> Result<T> {
    // Through `java.lang.foreign` or JNA no call shows the machine, but the process can name it.
    #[cfg(any(windows, all(unix, not(target_os = "android"))))]
    if HOME.get().is_none()
        && let Some(vm) = super::machine::running()
    {
        started(vm);
    }
    let home = HOME.get().ok_or_else(|| {
        Failed::before(
            "Rust has not met Java. Start it with `Machine`, or load this library through JNI and call it once",
        )
    })?;
    // SAFETY: the machine was started in this process, and one that ended says so.
    let env = unsafe { environment(home.vm) }
        .ok_or_else(|| Failed::before("Java or this thread has ended"))?;
    // SAFETY: the environment belongs to this thread, and every frame is left again.
    unsafe { framed(env, work) }
}

/// The same with an environment. A thread of Rust has no Java method whose end would free references.
///
/// # Safety
/// The environment belongs to this thread.
pub(super) unsafe fn framed<T>(
    env: *mut JNIEnv,
    work: impl FnOnce(&Java) -> Result<T>,
) -> Result<T> {
    let java = Java(env);
    // SAFETY: the caller promised the environment, and every frame is left again.
    unsafe {
        if ((**env).v1_6.PushLocalFrame)(env, 16) != JNI_OK {
            return Err(java.thrown(false));
        }
        let result = work(&java);
        ((**env).v1_6.PopLocalFrame)(env, null_mut());
        result
    }
}

/// Java on this thread.
pub(super) struct Java(pub(super) *mut JNIEnv);

// SAFETY of every block below: the environment belongs to this thread, all names end with a zero,
// and nothing is called while an exception is pending but what clears it.
impl Java {
    /// Fail with the pending exception if there is one.
    pub(super) fn checked<T>(&self, value: T, ran: bool) -> Result<T> {
        // SAFETY: see above.
        if unsafe { ((**self.0).v1_6.ExceptionCheck)(self.0) } {
            Err(self.thrown(ran))
        } else {
            Ok(value)
        }
    }

    /// Take the pending exception.
    pub(super) fn thrown(&self, ran: bool) -> Failed {
        // SAFETY: see above.
        let (text, thrown) = unsafe {
            let jni = &(**self.0).v1_6;
            let thrown = (jni.ExceptionOccurred)(self.0);
            (jni.ExceptionClear)(self.0);
            if thrown.is_null() {
                (None, None)
            } else {
                let class = (jni.GetObjectClass)(self.0, thrown);
                let print = (jni.GetMethodID)(
                    self.0,
                    class,
                    c"toString".as_ptr(),
                    c"()Ljava/lang/String;".as_ptr(),
                );
                let text = (jni.CallObjectMethodA)(self.0, thrown, print, std::ptr::null());
                let failed = (jni.ExceptionCheck)(self.0);
                (jni.ExceptionClear)(self.0);
                let text = (!failed && !text.is_null())
                    .then(|| String::from_utf16_lossy(&self.units(text)));
                (text, Object::new(self, thrown))
            }
        };
        Failed {
            text: text.unwrap_or_else(|| "Java failed without a printable reason.".into()),
            ran,
            thrown,
        }
    }

    pub(super) fn text(&self, text: &str) -> Result<jobject> {
        let units: Vec<u16> = text.encode_utf16().collect();
        let length = length(units.len())?;
        // SAFETY: see above.
        let made = unsafe { ((**self.0).v1_6.NewString)(self.0, units.as_ptr(), length) };
        self.made(made)
    }

    /// The letters of a Java text that is not null. Half a surrogate pair can be among them.
    fn units(&self, text: jobject) -> Vec<u16> {
        // SAFETY: see above.
        unsafe {
            let jni = &(**self.0).v1_6;
            let length = (jni.GetStringLength)(self.0, text);
            let mut units = vec![0; length as usize];
            (jni.GetStringRegion)(self.0, text, 0, length, units.as_mut_ptr());
            units
        }
    }

    /// What JNI made, or why it could not.
    fn made(&self, made: jobject) -> Result<jobject> {
        if made.is_null() {
            Err(self.thrown(false))
        } else {
            Ok(made)
        }
    }

    fn forget(&self, local: jobject) {
        // SAFETY: see above.
        unsafe { ((**self.0).v1_6.DeleteLocalRef)(self.0, local) }
    }

    fn method(
        &self,
        class: jobject,
        name: &std::ffi::CStr,
        signature: &std::ffi::CStr,
    ) -> Result<jni_sys::jmethodID> {
        // SAFETY: see above.
        let method = unsafe {
            ((**self.0).v1_6.GetMethodID)(self.0, class, name.as_ptr(), signature.as_ptr())
        };
        self.checked(method, false)
    }

    /// Call a method of this very signature that returns an object.
    fn object(
        &self,
        target: jobject,
        method: jni_sys::jmethodID,
        arguments: &[jvalue],
    ) -> Result<jobject> {
        // SAFETY: see above.
        let answer = unsafe {
            ((**self.0).v1_6.CallObjectMethodA)(self.0, target, method, arguments.as_ptr())
        };
        self.checked(answer, false)
    }

    /// Find a class by its name, as `java.lang.String` or `java.util.Map$Entry`.
    pub(super) fn class(&self, name: &str) -> Result<jobject> {
        let text = CString::new(name.replace('.', "/"))
            .map_err(|_| Failed::before("A class name holds a zero byte"))?;
        let loader = HOME.get().map_or(null_mut(), |home| home.loader);
        if loader.is_null() || name.starts_with("java.") {
            // SAFETY: see above.
            return self.made(unsafe { ((**self.0).v1_6.FindClass)(self.0, text.as_ptr()) });
        }
        // SAFETY: see above.
        let kind = unsafe { ((**self.0).v1_6.GetObjectClass)(self.0, loader) };
        let load = self.method(kind, c"loadClass", c"(Ljava/lang/String;)Ljava/lang/Class;")?;
        let name = jvalue {
            l: self.text(name)?,
        };
        self.object(loader, load, &[name])
    }
}

fn length(length: usize) -> Result<i32> {
    i32::try_from(length).map_err(|_| Failed::before("Java holds at most 2^31 - 1 elements"))
}

/// Keeps one Java object alive.
struct Kept(jobject);

// SAFETY: a global reference is valid on every thread.
unsafe impl Send for Kept {}
// SAFETY: as above.
unsafe impl Sync for Kept {}

impl Drop for Kept {
    fn drop(&mut self) {
        // Once Java or this thread has ended there is nothing left to free.
        let env = HOME
            .get()
            // SAFETY: the machine was started in this process.
            .and_then(|home| unsafe { environment(home.vm) });
        if let Some(env) = env {
            // SAFETY: nobody else holds this reference. Freeing is allowed while an exception waits.
            unsafe { ((**env).v1_6.DeleteGlobalRef)(env, self.0) }
        }
    }
}

/// Any Java object. A copy is the same object. Every declared class turns into one with
/// [`Class::object`], and [`cast`](Self::cast) turns it into a class again.
#[derive(Clone)]
pub struct Object(Arc<Kept>);

impl Object {
    fn new(java: &Java, local: jobject) -> Option<Self> {
        // SAFETY: the environment belongs to this thread.
        let global = unsafe { ((**java.0).v1_6.NewGlobalRef)(java.0, local) };
        (!global.is_null()).then(|| Self(Arc::new(Kept(global))))
    }

    /// This object as another of its classes or interfaces.
    ///
    /// # Errors
    /// Fails if it is no such thing, and if the class is not as declared.
    pub fn cast<C: Class>(&self) -> Result<C> {
        with(|java| {
            let class = C::declared().found(java)?.class.0.0;
            // SAFETY: the environment belongs to this thread, and both are alive.
            if unsafe { ((**java.0).v1_6.IsInstanceOf)(java.0, self.0.0, class) } {
                Ok(C::from_object(self.clone()))
            } else {
                Err(Failed::before(format!(
                    "The object is no {}",
                    C::declared().name
                )))
            }
        })
    }

    /// The Java text as an object, for a parameter that takes more than texts.
    ///
    /// # Errors
    /// Fails without Java or memory.
    pub fn from_text(text: &str) -> Result<Self> {
        with(|java| {
            let text = java.text(text)?;
            Self::new(java, text).ok_or_else(|| java.thrown(false))
        })
    }

    /// What `toString()` answers.
    ///
    /// # Errors
    /// Fails if that throws or answers null.
    pub fn text(&self) -> Result<String> {
        static TEXT: Declared = Declared::new(
            "java.lang.Object",
            &[Member {
                name: "toString",
                kind: Kind::Method,
                signature: |out| out.push_str("()Ljava/lang/String;"),
            }],
        );
        TEXT.call(0, Some(self), &[])
    }
}

impl fmt::Debug for Object {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.text() {
            Ok(text) => f.write_str(&text),
            Err(failed) => write!(f, "{failed}"),
        }
    }
}

/// A Java class that Rust declared with [`class`](macro@super::class).
pub trait Class: Clone + Send + Sync + Sized + 'static {
    /// The same object without its class.
    fn object(&self) -> &Object;
    #[doc(hidden)]
    fn declared() -> &'static Declared;
    #[doc(hidden)]
    fn from_object(object: Object) -> Self;

    /// Look the class up now, with everything declared of it. The first call does so anyway, before it
    /// runs anything.
    ///
    /// # Errors
    /// Fails if the class is missing here, or anything declared of it.
    fn check() -> Result<()> {
        with(|java| Self::declared().found(java).map(|_| ()))
    }
}

impl Class for Object {
    fn object(&self) -> &Object {
        self
    }

    fn declared() -> &'static Declared {
        static DECLARED: Declared = Declared::new("java.lang.Object", &[]);
        &DECLARED
    }

    fn from_object(object: Object) -> Self {
        object
    }
}

/// How a member is reached.
#[doc(hidden)]
#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    New,
    Method,
    Static,
    Field,
    StaticField,
}

#[doc(hidden)]
pub struct Member {
    pub name: &'static str,
    pub kind: Kind,
    /// Writes the descriptor.
    pub signature: fn(&mut String),
}

/// What Rust says of a class, and where Java has it once somebody looked.
#[doc(hidden)]
pub struct Declared {
    name: &'static str,
    members: &'static [Member],
    found: OnceLock<Found>,
}

struct Found {
    /// Keeps the numbers below valid.
    class: Object,
    /// A `jmethodID` or `jfieldID` for each member, in their order.
    members: Vec<*mut c_void>,
}

// SAFETY: the numbers are valid on every thread while the class is loaded.
unsafe impl Send for Found {}
// SAFETY: as above.
unsafe impl Sync for Found {}

impl Declared {
    #[must_use]
    pub const fn new(name: &'static str, members: &'static [Member]) -> Self {
        Self {
            name,
            members,
            found: OnceLock::new(),
        }
    }

    fn found(&self, java: &Java) -> Result<&Found> {
        if let Some(found) = self.found.get() {
            return Ok(found);
        }
        let class = java.class(self.name).map_err(|cause| Failed {
            text: format!("Java cannot give the class {}: {cause}", self.name),
            ..cause
        })?;
        let mut missing = String::new();
        let mut members = Vec::with_capacity(self.members.len());
        for member in self.members {
            let mut signature = String::new();
            (member.signature)(&mut signature);
            let id = java.member(class, member, &signature)?;
            if id.is_null() {
                let word = match member.kind {
                    Kind::New => "constructor",
                    Kind::Method => "method",
                    Kind::Static => "static method",
                    Kind::Field => "field",
                    Kind::StaticField => "static field",
                };
                missing += &format!("\n  {word} {} {signature}", member.name);
            }
            members.push(id);
        }
        if !missing.is_empty() {
            return Err(Failed::before(format!(
                "The class {} is not as declared. It has no{missing}",
                self.name
            )));
        }
        let class = Object::new(java, class).ok_or_else(|| java.thrown(false))?;
        Ok(self.found.get_or_init(|| Found { class, members }))
    }

    /// Call a member. Its descriptor says what it takes and answers, and the macro wrote that from the
    /// same types.
    pub fn call<T: Answer>(
        &self,
        member: usize,
        target: Option<&Object>,
        arguments: &[&dyn Passes],
    ) -> Result<T> {
        with(|java| {
            let found = self.found(java)?;
            let mut values = Vec::with_capacity(arguments.len());
            for argument in arguments {
                values.push(argument.pass(java)?);
            }
            let target = target.map_or(null_mut(), |object| object.0.0);
            let (kind, id) = (self.members[member].kind, found.members[member]);
            let class = found.class.0.0;
            // SAFETY: the member was found with the descriptor of exactly these types.
            let answer = unsafe { java.reach(kind, T::LETTER, class, target, id, &values) };
            // Reading a field runs nothing.
            T::take(java, java.checked(answer, true)?).map_err(|failed| match failed.thrown {
                None => Failed {
                    text: format!(
                        "{}.{} {}",
                        self.name, self.members[member].name, failed.text
                    ),
                    ..failed
                },
                Some(_) => failed,
            })
        })
    }
}

/// Picks the function of JNI by how a member is reached and by what it answers.
macro_rules! reach {
    ($java:ident, $kind:ident, $letter:ident, $class:ident, $target:ident, $id:ident, $arguments:ident,
     $($pattern:literal $field:ident $method:ident $static:ident $get:ident $get_static:ident;)*) => {
        match ($kind, $letter) {
            $(
                (Kind::Method, $pattern) => jvalue {
                    $field: ($java.$method)($target.0, $target.1, $id.cast(), $arguments),
                },
                (Kind::Static, $pattern) => jvalue {
                    $field: ($java.$static)($target.0, $class, $id.cast(), $arguments),
                },
                (Kind::Field, $pattern) => jvalue {
                    $field: ($java.$get)($target.0, $target.1, $id.cast()),
                },
                (Kind::StaticField, $pattern) => jvalue {
                    $field: ($java.$get_static)($target.0, $class, $id.cast()),
                },
            )*
            (Kind::New, _) => jvalue {
                l: ($java.NewObjectA)($target.0, $class, $id.cast(), $arguments),
            },
            (Kind::Method, _) => {
                ($java.CallVoidMethodA)($target.0, $target.1, $id.cast(), $arguments);
                jvalue { j: 0 }
            }
            (Kind::Static, _) => {
                ($java.CallStaticVoidMethodA)($target.0, $class, $id.cast(), $arguments);
                jvalue { j: 0 }
            }
            // No field has the type of nothing, so none was found.
            (Kind::Field | Kind::StaticField, _) => jvalue { j: 0 },
        }
    };
}

impl Java {
    /// The number of a member, or null if the class has no such one.
    fn member(&self, class: jobject, member: &Member, signature: &str) -> Result<*mut c_void> {
        let zero = |_| Failed::before("A name holds a zero byte");
        let name = CString::new(member.name).map_err(zero)?;
        let signature = CString::new(signature).map_err(zero)?;
        let (name, signature) = (name.as_ptr(), signature.as_ptr());
        // SAFETY: the environment belongs to this thread, and both texts end with a zero.
        unsafe {
            let jni = &(**self.0).v1_6;
            let id: *mut c_void = match member.kind {
                Kind::New | Kind::Method => {
                    (jni.GetMethodID)(self.0, class, name, signature).cast()
                }
                Kind::Static => (jni.GetStaticMethodID)(self.0, class, name, signature).cast(),
                Kind::Field => (jni.GetFieldID)(self.0, class, name, signature).cast(),
                Kind::StaticField => (jni.GetStaticFieldID)(self.0, class, name, signature).cast(),
            };
            if id.is_null() {
                let failed = self.thrown(false);
                // Finding a member also runs what a class does first, and that has its own errors.
                if !failed.text.starts_with("java.lang.NoSuch") {
                    return Err(failed);
                }
            }
            Ok(id)
        }
    }

    /// # Safety
    /// The id belongs to the class, and its descriptor fits the kind, the letter and the arguments.
    unsafe fn reach(
        &self,
        kind: Kind,
        letter: char,
        class: jobject,
        target: jobject,
        id: *mut c_void,
        arguments: &[jvalue],
    ) -> jvalue {
        let arguments = arguments.as_ptr();
        let target = (self.0, target);
        // SAFETY: the caller promised all of it.
        unsafe {
            let jni = &(**self.0).v1_6;
            reach! { jni, kind, letter, class, target, id, arguments,
                'Z' z CallBooleanMethodA CallStaticBooleanMethodA GetBooleanField GetStaticBooleanField;
                'B' b CallByteMethodA CallStaticByteMethodA GetByteField GetStaticByteField;
                'C' c CallCharMethodA CallStaticCharMethodA GetCharField GetStaticCharField;
                'S' s CallShortMethodA CallStaticShortMethodA GetShortField GetStaticShortField;
                'I' i CallIntMethodA CallStaticIntMethodA GetIntField GetStaticIntField;
                'J' j CallLongMethodA CallStaticLongMethodA GetLongField GetStaticLongField;
                'F' f CallFloatMethodA CallStaticFloatMethodA GetFloatField GetStaticFloatField;
                'D' d CallDoubleMethodA CallStaticDoubleMethodA GetDoubleField GetStaticDoubleField;
                'L' l CallObjectMethodA CallStaticObjectMethodA GetObjectField GetStaticObjectField;
            }
        }
    }
}

/// A value on its way into Java.
#[doc(hidden)]
pub trait Passes {
    #[expect(private_interfaces, reason = "only this module can implement it")]
    fn pass(&self, java: &Java) -> Result<jvalue>;
}

/// What a declared method can take: numbers, `bool`, `u16` for a `char`, `&str`, a class by
/// reference, a slice of those, and `Option` of whatever may be null.
#[diagnostic::on_unimplemented(
    message = "a Java method cannot take `{Self}`",
    note = "it takes numbers, `bool`, `u16` for a `char`, `&str`, `&Class`, slices of those and `Option` of whatever may be null"
)]
pub trait Argument: Passes {
    #[doc(hidden)]
    fn signature(out: &mut String);
}

/// What a declared method can answer: `()`, numbers, `bool`, `u16` for a `char`, `String`, a class,
/// a `Vec` of those, and `Option` of whatever may be null.
#[diagnostic::on_unimplemented(
    message = "a Java method cannot answer `{Self}`",
    note = "it answers `()`, numbers, `bool`, `u16` for a `char`, `String`, a class, a `Vec` of those and `Option` of whatever may be null"
)]
pub trait Answer: Sized {
    #[doc(hidden)]
    const LETTER: char;
    #[doc(hidden)]
    fn signature(out: &mut String);
    #[doc(hidden)]
    #[expect(private_interfaces, reason = "only this module can implement it")]
    fn take(java: &Java, value: jvalue) -> Result<Self>;
}

/// What stands behind the `Result` of a method.
#[doc(hidden)]
#[diagnostic::on_unimplemented(
    message = "a Java method can always throw, so it returns `java::Result<..>` and not `{Self}`"
)]
pub trait Returned {
    type Value: Answer;
}

impl<T: Answer> Returned for Result<T> {
    type Value = T;
}

/// An argument that can be null in Java.
#[doc(hidden)]
pub trait TakesNull {}

/// An answer that can be null in Java.
#[doc(hidden)]
pub trait AnswersNull {}

/// Something an array can hold.
#[doc(hidden)]
pub trait Element: Sized {
    fn element(out: &mut String);
    #[expect(private_interfaces, reason = "only this module can implement it")]
    fn into_array(java: &Java, all: &[Self]) -> Result<jobject>;
}

/// The same for what comes out of one.
#[doc(hidden)]
pub trait Owned: Element {
    #[expect(private_interfaces, reason = "only this module can implement it")]
    fn from_array(java: &Java, array: jobject) -> Result<Vec<Self>>;
}

fn null() -> Failed {
    Failed {
        text: "answered null. Declare an `Option` if it may".into(),
        ran: true,
        thrown: None,
    }
}

fn array_length(java: &Java, array: jobject) -> i32 {
    // SAFETY: the environment belongs to this thread, and the array is alive.
    unsafe { ((**java.0).v1_6.GetArrayLength)(java.0, array) }
}

macro_rules! numbers {
    ($($ty:ty, $letter:literal, $field:ident, $new:ident, $set:ident, $get:ident;)*) => {$(
        impl Passes for $ty {
            #[expect(private_interfaces, reason = "see the trait")]
            fn pass(&self, _: &Java) -> Result<jvalue> {
                Ok(jvalue { $field: *self })
            }
        }

        impl Argument for $ty {
            fn signature(out: &mut String) {
                out.push($letter);
            }
        }

        impl Answer for $ty {
            const LETTER: char = $letter;

            fn signature(out: &mut String) {
                out.push($letter);
            }

            #[expect(private_interfaces, reason = "see the trait")]
            fn take(_: &Java, value: jvalue) -> Result<Self> {
                // SAFETY: the method was called through the function for this type.
                Ok(unsafe { value.$field })
            }
        }

        elements!($ty, $ty, $letter, $new, $set, $get);
    )*};
}

/// Arrays of numbers, copied in one go.
macro_rules! elements {
    ($ty:ty, $wire:ty, $letter:literal, $new:ident, $set:ident, $get:ident) => {
        impl Element for $ty {
            fn element(out: &mut String) {
                out.push($letter);
            }

            #[expect(private_interfaces, reason = "see the trait")]
            fn into_array(java: &Java, all: &[Self]) -> Result<jobject> {
                let length = length(all.len())?;
                // SAFETY: the environment belongs to this thread, and the array has this length.
                unsafe {
                    let jni = &(**java.0).v1_6;
                    let array = java.made((jni.$new)(java.0, length))?;
                    (jni.$set)(java.0, array, 0, length, all.as_ptr().cast::<$wire>());
                    Ok(array)
                }
            }
        }

        impl Owned for $ty {
            #[expect(private_interfaces, reason = "see the trait")]
            fn from_array(java: &Java, array: jobject) -> Result<Vec<Self>> {
                let length = array_length(java, array);
                let mut all = vec![<$ty>::default(); length as usize];
                // SAFETY: as above.
                unsafe {
                    ((**java.0).v1_6.$get)(
                        java.0,
                        array,
                        0,
                        length,
                        all.as_mut_ptr().cast::<$wire>(),
                    );
                }
                Ok(all)
            }
        }
    };
}

numbers! {
    bool, 'Z', z, NewBooleanArray, SetBooleanArrayRegion, GetBooleanArrayRegion;
    i8, 'B', b, NewByteArray, SetByteArrayRegion, GetByteArrayRegion;
    u16, 'C', c, NewCharArray, SetCharArrayRegion, GetCharArrayRegion;
    i16, 'S', s, NewShortArray, SetShortArrayRegion, GetShortArrayRegion;
    i32, 'I', i, NewIntArray, SetIntArrayRegion, GetIntArrayRegion;
    i64, 'J', j, NewLongArray, SetLongArrayRegion, GetLongArrayRegion;
    f32, 'F', f, NewFloatArray, SetFloatArrayRegion, GetFloatArrayRegion;
    f64, 'D', d, NewDoubleArray, SetDoubleArrayRegion, GetDoubleArrayRegion;
}
// Bytes are what Rust calls them. Only alone does a Java `byte` have a sign that matters.
elements!(
    u8,
    i8,
    'B',
    NewByteArray,
    SetByteArrayRegion,
    GetByteArrayRegion
);

impl Answer for () {
    const LETTER: char = 'V';

    fn signature(out: &mut String) {
        out.push('V');
    }

    #[expect(private_interfaces, reason = "see the trait")]
    fn take(_: &Java, _: jvalue) -> Result<Self> {
        Ok(())
    }
}

fn class_signature(name: &str, out: &mut String) {
    out.push('L');
    out.extend(
        name.chars()
            .map(|letter| if letter == '.' { '/' } else { letter }),
    );
    out.push(';');
}

const TEXT: &str = "java.lang.String";

/// An array of objects, each made and freed on its own so that any number fits.
fn array_of<T>(
    java: &Java,
    class: jobject,
    all: &[T],
    make: impl Fn(&T) -> Result<(jobject, bool)>,
) -> Result<jobject> {
    let count = length(all.len())?;
    // SAFETY: the environment belongs to this thread, and the class is alive.
    let array =
        java.made(unsafe { ((**java.0).v1_6.NewObjectArray)(java.0, count, class, null_mut()) })?;
    for (at, one) in (0..count).zip(all) {
        let (object, local) = make(one)?;
        // SAFETY: as above, and the array has this place.
        unsafe { ((**java.0).v1_6.SetObjectArrayElement)(java.0, array, at, object) };
        java.checked((), false)?;
        if local {
            java.forget(object);
        }
    }
    Ok(array)
}

fn all_of<T>(java: &Java, array: jobject, take: impl Fn(jobject) -> Result<T>) -> Result<Vec<T>> {
    (0..array_length(java, array))
        .map(|at| {
            // SAFETY: the environment belongs to this thread, and the array has this place.
            let object = unsafe { ((**java.0).v1_6.GetObjectArrayElement)(java.0, array, at) };
            let taken = take(java.checked(object, true)?);
            java.forget(object);
            taken
        })
        .collect()
}

macro_rules! text_elements {
    ($($ty:ty)*) => {$(
        impl Element for $ty {
            fn element(out: &mut String) {
                class_signature(TEXT, out);
            }

            #[expect(private_interfaces, reason = "see the trait")]
            fn into_array(java: &Java, all: &[Self]) -> Result<jobject> {
                let class = java.class(TEXT)?;
                array_of(java, class, all, |text| Ok((java.text(text)?, true)))
            }
        }
    )*};
}
text_elements!(String & str);

impl Owned for String {
    #[expect(private_interfaces, reason = "see the trait")]
    fn from_array(java: &Java, array: jobject) -> Result<Vec<Self>> {
        all_of(java, array, |text| Self::take(java, jvalue { l: text }))
    }
}

impl<C: Class> Element for C {
    fn element(out: &mut String) {
        class_signature(C::declared().name, out);
    }

    #[expect(private_interfaces, reason = "see the trait")]
    fn into_array(java: &Java, all: &[Self]) -> Result<jobject> {
        let class = C::declared().found(java)?.class.0.0;
        array_of(java, class, all, |one| Ok((one.object().0.0, false)))
    }
}

impl<C: Class> Owned for C {
    #[expect(private_interfaces, reason = "see the trait")]
    fn from_array(java: &Java, array: jobject) -> Result<Vec<Self>> {
        all_of(java, array, |object| C::take(java, jvalue { l: object }))
    }
}

impl Passes for &str {
    #[expect(private_interfaces, reason = "see the trait")]
    fn pass(&self, java: &Java) -> Result<jvalue> {
        Ok(jvalue {
            l: java.text(self)?,
        })
    }
}

impl Argument for &str {
    fn signature(out: &mut String) {
        class_signature(TEXT, out);
    }
}

impl<C: Class> Passes for &C {
    #[expect(private_interfaces, reason = "see the trait")]
    fn pass(&self, _: &Java) -> Result<jvalue> {
        Ok(jvalue {
            l: self.object().0.0,
        })
    }
}

impl<C: Class> Argument for &C {
    fn signature(out: &mut String) {
        class_signature(C::declared().name, out);
    }
}

impl<T: Element> Passes for &[T] {
    #[expect(private_interfaces, reason = "see the trait")]
    fn pass(&self, java: &Java) -> Result<jvalue> {
        Ok(jvalue {
            l: T::into_array(java, self)?,
        })
    }
}

impl<T: Element> Argument for &[T] {
    fn signature(out: &mut String) {
        out.push('[');
        T::element(out);
    }
}

impl TakesNull for &str {}
impl<C: Class> TakesNull for &C {}
impl<T: Element> TakesNull for &[T] {}
impl AnswersNull for String {}
impl<C: Class> AnswersNull for C {}
impl<T: Owned> AnswersNull for Vec<T> {}

impl<T: Passes + TakesNull> Passes for Option<T> {
    #[expect(private_interfaces, reason = "see the trait")]
    fn pass(&self, java: &Java) -> Result<jvalue> {
        self.as_ref()
            .map_or(Ok(jvalue { l: null_mut() }), |some| some.pass(java))
    }
}

impl<T: Argument + TakesNull> Argument for Option<T> {
    fn signature(out: &mut String) {
        T::signature(out);
    }
}

impl Answer for String {
    const LETTER: char = 'L';

    fn signature(out: &mut String) {
        class_signature(TEXT, out);
    }

    #[expect(private_interfaces, reason = "see the trait")]
    fn take(java: &Java, value: jvalue) -> Result<Self> {
        // SAFETY: the method answered an object.
        let text = unsafe { value.l };
        if text.is_null() {
            return Err(null());
        }
        // A replacement would pass for what the method answered.
        String::from_utf16(&java.units(text)).map_err(|_| Failed {
            text: "answered a text with half of a surrogate pair, which Rust cannot hold".into(),
            ran: true,
            thrown: None,
        })
    }
}

impl<C: Class> Answer for C {
    const LETTER: char = 'L';

    fn signature(out: &mut String) {
        class_signature(C::declared().name, out);
    }

    #[expect(private_interfaces, reason = "see the trait")]
    fn take(java: &Java, value: jvalue) -> Result<Self> {
        // SAFETY: the method answered an object.
        let object = unsafe { value.l };
        if object.is_null() {
            return Err(null());
        }
        Object::new(java, object)
            .map(C::from_object)
            .ok_or_else(|| java.thrown(true))
    }
}

impl<T: Owned> Answer for Vec<T> {
    const LETTER: char = 'L';

    fn signature(out: &mut String) {
        out.push('[');
        T::element(out);
    }

    #[expect(private_interfaces, reason = "see the trait")]
    fn take(java: &Java, value: jvalue) -> Result<Self> {
        // SAFETY: the method answered an array.
        let array = unsafe { value.l };
        if array.is_null() {
            return Err(null());
        }
        T::from_array(java, array)
    }
}

impl<T: Answer + AnswersNull> Answer for Option<T> {
    const LETTER: char = T::LETTER;

    fn signature(out: &mut String) {
        T::signature(out);
    }

    #[expect(private_interfaces, reason = "see the trait")]
    fn take(java: &Java, value: jvalue) -> Result<Self> {
        // SAFETY: only what can be null is `AnswersNull`, and that is an object.
        if unsafe { value.l }.is_null() {
            return Ok(None);
        }
        T::take(java, value).map(Some)
    }
}
