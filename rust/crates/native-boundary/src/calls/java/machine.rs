use std::{
    ffi::{CString, c_void},
    path::Path,
    ptr::null_mut,
};

use jni_sys::{
    JNI_OK, JNI_VERSION_1_8, JNINativeMethod, JavaVM, JavaVMInitArgs, JavaVMOption, jint, jvalue,
};

use super::{
    Natives,
    class::{self, Failed, Java, framed},
    environment,
};

/// Java running inside this Rust program.
///
/// One program can start it once, also after [`end`](Self::end). Start it on the main thread or any
/// other, and use it from every thread.
#[derive(Clone, Copy)]
pub struct Machine(*mut JavaVM);

// SAFETY: the machine is made for many threads, and `environment` introduces each one to it.
unsafe impl Send for Machine {}
// SAFETY: as above.
unsafe impl Sync for Machine {}

type Create = unsafe extern "system" fn(*mut *mut JavaVM, *mut *mut c_void, *mut c_void) -> jint;

impl Machine {
    /// Start the Java 9 or newer in `home` with the options of the `java` command, such as
    /// `-Djava.class.path=app.jar`.
    ///
    /// List the services of this program that Java may open: `text_search::JAVA` for a module
    /// `text_search`. There Java opens them with `Library.inProgram()`.
    ///
    /// # Errors
    /// Fails when there is no Java, when it refuses an option, when this program had one already, or
    /// when the class path lacks the code generated from the same source for a service.
    pub fn start(home: &Path, options: &[&str], services: &[&Natives]) -> Result<Self, String> {
        let folder = if cfg!(windows) { "bin" } else { "lib" };
        let name = format!(
            "{}jvm{}",
            std::env::consts::DLL_PREFIX,
            std::env::consts::DLL_SUFFIX
        );
        let file = home.join(folder).join("server").join(name);
        let create = load(&file, c"JNI_CreateJavaVM")
            .ok_or_else(|| format!("There is no Java in {}.", home.display()))?;
        let texts = options
            .iter()
            .map(|option| CString::new(*option).map_err(|_| "An option holds a zero byte."))
            .collect::<Result<Vec<_>, _>>()?;
        let mut options: Vec<_> = texts
            .iter()
            .map(|text| JavaVMOption {
                optionString: text.as_ptr().cast_mut(),
                extraInfo: null_mut(),
            })
            .collect();
        let mut arguments = JavaVMInitArgs {
            version: JNI_VERSION_1_8,
            nOptions: options.len() as jint,
            options: options.as_mut_ptr(),
            ignoreUnrecognized: false,
        };
        let (mut vm, mut env) = (null_mut(), null_mut());
        // SAFETY: the function has this type in every Java, and the arguments live through the call.
        let status = unsafe {
            let create = std::mem::transmute::<*mut c_void, Create>(create);
            create(&raw mut vm, &raw mut env, (&raw mut arguments).cast())
        };
        if status != JNI_OK {
            return Err(format!(
                "Java did not start and gave the number {status}. It says why on the error output."
            ));
        }
        class::started(vm);
        let machine = Self(vm);
        machine.with(|java| {
            services
                .iter()
                .try_for_each(|service| java.register(service))
        })?;
        Ok(machine)
    }

    /// Run `static void main(String[])` of a class on this thread, and return when it returns. Its
    /// threads and the functions it passed to Rust go on.
    ///
    /// # Errors
    /// Fails when there is no such class or method, or with what it threw.
    pub fn main(&self, class: &str, arguments: &[&str]) -> Result<(), String> {
        self.with(|java| java.main(class, arguments))
    }

    /// Wait until all Java threads but daemons have ended, run the shutdown hooks and stop Java. A
    /// function passed to Rust answers with an error afterwards.
    pub fn end(self) {
        // SAFETY: the machine lives until this returns.
        unsafe {
            ((**self.0).v1_2.DestroyJavaVM)(self.0);
        }
    }

    fn with<T>(&self, work: impl FnOnce(&Java) -> class::Result<T>) -> Result<T, String> {
        // SAFETY: a machine that ended says so instead of answering.
        let env = unsafe { environment(self.0) }.ok_or("Java has ended.")?;
        // SAFETY: the environment belongs to this thread.
        unsafe { framed(env, work) }.map_err(|failed| failed.to_string())
    }
}

// SAFETY of every block below: the environment belongs to this thread, all names end with a zero,
// and nothing is called while an exception is pending but what clears it.
impl Java {
    fn register(&self, service: &Natives) -> class::Result<()> {
        let class = service.class.trim_start_matches("Java_").replace('_', ".");
        let class = self.class(&class).map_err(|cause| {
            Failed::before(format!("The class path lacks the code generated for a service, or holds an older one: {cause}"))
        })?;
        let method = |name: &'static std::ffi::CStr, signature: &'static std::ffi::CStr, run| {
            JNINativeMethod {
                name: name.as_ptr().cast_mut(),
                signature: signature.as_ptr().cast_mut(),
                fnPtr: run,
            }
        };
        let methods = [
            method(c"call", c"(IJIJI)D", service.call as *mut c_void),
            method(
                c"address",
                c"(Ljava/nio/ByteBuffer;)J",
                service.address as *mut c_void,
            ),
            method(
                c"invoker",
                c"(Ljava/lang/Class;)J",
                service.invoker as *mut c_void,
            ),
        ];
        // SAFETY: see above. The functions have the types of these methods.
        let status = unsafe {
            ((**self.0).v1_6.RegisterNatives)(
                self.0,
                class,
                methods.as_ptr(),
                methods.len() as jint,
            )
        };
        if status == JNI_OK {
            Ok(())
        } else {
            Err(self.thrown(false))
        }
    }

    fn main(&self, class: &str, arguments: &[&str]) -> class::Result<()> {
        let class = self.class(class)?;
        let text = self.class("java.lang.String")?;
        // SAFETY: see above.
        unsafe {
            let jni = &(**self.0).v1_6;
            let main = (jni.GetStaticMethodID)(
                self.0,
                class,
                c"main".as_ptr(),
                c"([Ljava/lang/String;)V".as_ptr(),
            );
            if main.is_null() {
                return Err(self.thrown(false));
            }
            let list = (jni.NewObjectArray)(self.0, arguments.len() as jint, text, null_mut());
            if list.is_null() {
                return Err(self.thrown(false));
            }
            for (at, argument) in arguments.iter().enumerate() {
                let argument = self.text(argument)?;
                (jni.SetObjectArrayElement)(self.0, list, at as jint, argument);
                (jni.DeleteLocalRef)(self.0, argument);
            }
            (jni.CallStaticVoidMethodA)(self.0, class, main, &jvalue { l: list });
            self.checked((), true)
        }
    }
}

#[cfg(unix)]
fn load(file: &Path, symbol: &std::ffi::CStr) -> Option<*mut c_void> {
    use std::{
        ffi::{c_char, c_int},
        os::unix::ffi::OsStrExt,
    };
    unsafe extern "C" {
        fn dlopen(file: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(library: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }
    const LAZY: c_int = 1;
    let file = CString::new(file.as_os_str().as_bytes()).ok()?;
    // SAFETY: both texts end with a zero. Java stays loaded for good.
    let found = unsafe {
        let library = dlopen(file.as_ptr(), LAZY);
        if library.is_null() {
            return None;
        }
        dlsym(library, symbol.as_ptr())
    };
    (!found.is_null()).then_some(found)
}

#[cfg(windows)]
fn load(file: &Path, symbol: &std::ffi::CStr) -> Option<*mut c_void> {
    use std::{ffi::c_char, os::windows::ffi::OsStrExt};

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn LoadLibraryExW(file: *const u16, reserved: *mut c_void, flags: u32) -> *mut c_void;
        fn GetProcAddress(library: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }
    /// Look for what the file needs beside the file.
    const ALTERED_SEARCH_PATH: u32 = 8;
    let open = |file: &Path| {
        let file: Vec<u16> = file.as_os_str().encode_wide().chain([0]).collect();
        // SAFETY: the text ends with a zero.
        unsafe { LoadLibraryExW(file.as_ptr(), null_mut(), ALTERED_SEARCH_PATH) }
    };
    // Java brings the C runtime one folder above the machine, where only its own command finds it.
    // A new Windows has no other. Once loaded, the machine takes it by its name.
    for name in ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"] {
        open(&file.parent()?.parent()?.join(name));
    }
    let library = open(file);
    // SAFETY: the text ends with a zero. Java stays loaded for good.
    let found = unsafe {
        if library.is_null() {
            return None;
        }
        GetProcAddress(library, symbol.as_ptr())
    };
    (!found.is_null()).then_some(found)
}

/// The machine that runs in this process already. The `java` command shows its functions to every
/// library.
pub(super) fn running() -> Option<*mut JavaVM> {
    type Created = unsafe extern "system" fn(*mut *mut JavaVM, jint, *mut jint) -> jint;
    let created = loaded(c"JNI_GetCreatedJavaVMs")?;
    let (mut vm, mut count) = (null_mut(), 0);
    // SAFETY: the function has this type in every Java, and it writes at most one.
    let status = unsafe {
        let created = std::mem::transmute::<*mut c_void, Created>(created);
        created(&raw mut vm, 1, &raw mut count)
    };
    (status == JNI_OK && count == 1).then_some(vm)
}

/// A function of a library that is loaded already.
#[cfg(unix)]
fn loaded(symbol: &std::ffi::CStr) -> Option<*mut c_void> {
    unsafe extern "C" {
        fn dlsym(library: *mut c_void, symbol: *const std::ffi::c_char) -> *mut c_void;
    }
    // `RTLD_DEFAULT`
    let everywhere = if cfg!(target_os = "linux") { 0 } else { -2 };
    // SAFETY: the text ends with a zero.
    let found = unsafe {
        dlsym(
            std::ptr::without_provenance_mut(everywhere as usize),
            symbol.as_ptr(),
        )
    };
    (!found.is_null()).then_some(found)
}

#[cfg(windows)]
fn loaded(symbol: &std::ffi::CStr) -> Option<*mut c_void> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut c_void;
        fn GetProcAddress(library: *mut c_void, symbol: *const std::ffi::c_char) -> *mut c_void;
    }
    let name: Vec<u16> = "jvm.dll\0".encode_utf16().collect();
    // SAFETY: both texts end with a zero.
    let found = unsafe {
        let library = GetModuleHandleW(name.as_ptr());
        if library.is_null() {
            return None;
        }
        GetProcAddress(library, symbol.as_ptr())
    };
    (!found.is_null()).then_some(found)
}
