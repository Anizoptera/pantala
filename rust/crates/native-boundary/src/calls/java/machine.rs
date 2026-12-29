use std::{
    ffi::{CString, c_void},
    path::Path,
    ptr::null_mut,
};

use jni_sys::{
    JNI_OK, JNI_VERSION_1_8, JNIEnv, JNINativeMethod, JavaVM, JavaVMInitArgs, JavaVMOption, jint,
    jobject, jvalue,
};

use super::{Natives, environment};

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

    fn with<T>(&self, work: impl FnOnce(&Java) -> Result<T, String>) -> Result<T, String> {
        // SAFETY: a machine that ended says so instead of answering.
        let env = unsafe { environment(self.0) }.ok_or("Java has ended.")?;
        // A thread of Rust has no Java method that would end and free its references.
        // SAFETY: the environment belongs to this thread, and every frame is left again.
        unsafe {
            if ((**env).v1_6.PushLocalFrame)(env, 16) != JNI_OK {
                return Err(Java(env).thrown());
            }
            let result = work(&Java(env));
            ((**env).v1_6.PopLocalFrame)(env, null_mut());
            result
        }
    }
}

/// Java on this thread.
struct Java(*mut JNIEnv);

// SAFETY of every block below: the environment belongs to this thread, all names end with a zero,
// and nothing is called while an exception is pending but what clears it.
impl Java {
    fn class(&self, name: &str) -> Result<jobject, String> {
        let name = CString::new(name).map_err(|_| "A class name holds a zero byte.")?;
        // SAFETY: see above.
        let class = unsafe { ((**self.0).v1_6.FindClass)(self.0, name.as_ptr()) };
        if class.is_null() {
            Err(self.thrown())
        } else {
            Ok(class)
        }
    }

    fn register(&self, service: &Natives) -> Result<(), String> {
        let class = service.class.trim_start_matches("Java_").replace('_', "/");
        let class = self.class(&class).map_err(|cause| {
            format!("The class path lacks the code generated for a service, or holds an older one: {cause}")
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
            Err(self.thrown())
        }
    }

    fn main(&self, class: &str, arguments: &[&str]) -> Result<(), String> {
        let class = self.class(&class.replace('.', "/"))?;
        let text = self.class("java/lang/String")?;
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
                return Err(self.thrown());
            }
            let list = (jni.NewObjectArray)(self.0, arguments.len() as jint, text, null_mut());
            if list.is_null() {
                return Err(self.thrown());
            }
            for (at, argument) in arguments.iter().enumerate() {
                let units: Vec<u16> = argument.encode_utf16().collect();
                let argument = (jni.NewString)(self.0, units.as_ptr(), units.len() as jint);
                if argument.is_null() {
                    return Err(self.thrown());
                }
                (jni.SetObjectArrayElement)(self.0, list, at as jint, argument);
                (jni.DeleteLocalRef)(self.0, argument);
            }
            (jni.CallStaticVoidMethodA)(self.0, class, main, &jvalue { l: list });
            if (jni.ExceptionCheck)(self.0) {
                Err(self.thrown())
            } else {
                Ok(())
            }
        }
    }

    /// Take the pending exception and return its text.
    fn thrown(&self) -> String {
        // SAFETY: see above.
        unsafe {
            let jni = &(**self.0).v1_6;
            let thrown = (jni.ExceptionOccurred)(self.0);
            (jni.ExceptionClear)(self.0);
            if !thrown.is_null() {
                let class = (jni.GetObjectClass)(self.0, thrown);
                let print = (jni.GetMethodID)(
                    self.0,
                    class,
                    c"toString".as_ptr(),
                    c"()Ljava/lang/String;".as_ptr(),
                );
                let text = (jni.CallObjectMethodA)(self.0, thrown, print, std::ptr::null());
                if !(jni.ExceptionCheck)(self.0) && !text.is_null() {
                    let length = (jni.GetStringLength)(self.0, text);
                    let mut units = vec![0; length as usize];
                    (jni.GetStringRegion)(self.0, text, 0, length, units.as_mut_ptr());
                    return String::from_utf16_lossy(&units);
                }
                (jni.ExceptionClear)(self.0);
            }
        }
        "Java failed without a printable reason.".into()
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
