//! What a Java class needs beside the C symbol. The JVM and Android find a native method by the
//! name of its class, and that name holds the fingerprint of the service. A library built from other
//! source therefore fails to link before anything ran, and nobody has to list the services.
//!
//! Requests and replies lie in memory outside the collector's reach. Copying Java arrays through JNI
//! takes several times as long as a small call, and lending them holds the collector up until the
//! function returns.

use std::{cell::RefCell, ffi::c_void, ptr::null_mut, sync::OnceLock};

use jni_sys::{JNI_OK, JNI_VERSION_1_6, JavaVM, jmethodID, jvalue};
#[doc(hidden)]
pub use jni_sys::{JNIEnv, jclass, jdouble, jint, jlong, jobject};

mod class;
pub use self::class::{Answer, Argument, Class, Failed, Object, Result};
#[doc(hidden)]
pub use self::class::{Declared, Kind, Member, Returned};
/// Makes a Rust type of a Java class that already exists, from a trait that declares what you use of
/// it.
///
/// ```
/// use native_boundary::calls::java;
///
/// #[java::class("java.lang.StringBuilder")]
/// pub trait StringBuilder {
///     #[java(new)]
///     fn new(text: &str) -> java::Result<StringBuilder>;
///     fn append(&self, number: i32) -> java::Result<StringBuilder>;
///     #[java(name = "append")]
///     fn append_text(&self, text: Option<&str>) -> java::Result<StringBuilder>;
///     fn length(&self) -> java::Result<i32>;
/// }
/// ```
///
/// A function without `self` is static, and `#[java(field)]` reads a field. The Rust name becomes
/// `camelCase`, one with a capital letter stays, and `#[java(name = "..")]` gives any other. The types
/// choose the overload. The first call looks up everything declared here, and if anything is missing
/// it fails before any method ran. [`Class::check`] does that earlier.
pub use native_boundary_derive::java_class as class;

// Android starts Java itself, and WebAssembly has none.
#[cfg(any(windows, all(unix, not(target_os = "android"))))]
mod machine;
#[cfg(any(windows, all(unix, not(target_os = "android"))))]
pub use machine::Machine;

/// One service of this program, for [`Machine::start`]. Every exported module holds its own as
/// `JAVA`.
pub struct Natives {
    #[doc(hidden)]
    pub class: &'static str,
    #[doc(hidden)]
    pub call:
        unsafe extern "system" fn(*mut JNIEnv, jobject, jint, jlong, jint, jlong, jint) -> jdouble,
    #[doc(hidden)]
    pub address: unsafe extern "system" fn(*mut JNIEnv, jobject, jobject) -> jlong,
    #[doc(hidden)]
    pub invoker: unsafe extern "system" fn(*mut JNIEnv, jobject, jclass) -> jlong,
}

/// The Java method that runs a function a caller passed to Rust.
struct Functions {
    vm: *mut JavaVM,
    class: jclass,
    invoke: jmethodID,
}

// SAFETY: the machine outlives the library, and a global reference and a method id are valid on
// every thread.
unsafe impl Send for Functions {}
// SAFETY: as above.
unsafe impl Sync for Functions {}

static FUNCTIONS: OnceLock<Functions> = OnceLock::new();

#[doc(hidden)]
/// The address of a direct buffer, or zero if this machine does not reveal it.
///
/// # Safety
/// Only the Java machine calls this, with its own environment, an object of the class that has this
/// method and one of `ByteBuffer`.
pub unsafe fn address(env: *mut JNIEnv, entry: jobject, buffer: jobject) -> jlong {
    // SAFETY: the caller promised all of them.
    unsafe {
        class::arrived(env, entry);
        ((**env).v1_6.GetDirectBufferAddress)(env, buffer) as jlong
    }
}

#[doc(hidden)]
/// The address to connect a port with, so that Rust can run `static void invoke(int, int)` of
/// `class`. Zero if the class has no such method. The class comes from Java, because a native
/// thread would search for it in the wrong class loader.
///
/// # Safety
/// Only the Java machine calls this, with its own environment and a class.
pub unsafe fn invoker(env: *mut JNIEnv, class: jclass) -> jlong {
    if FUNCTIONS.get().is_none() {
        // SAFETY: the caller promised both, and the names end with a zero.
        let found = unsafe {
            let jni = &(**env).v1_6;
            let mut vm = null_mut();
            let invoke = (jni.GetStaticMethodID)(env, class, c"invoke".as_ptr(), c"(II)V".as_ptr());
            if invoke.is_null() || (jni.GetJavaVM)(env, &raw mut vm) != JNI_OK {
                return 0;
            }
            Functions {
                vm,
                class: (jni.NewGlobalRef)(env, class),
                invoke,
            }
        };
        // Another thread may have been faster. Its reference does the same.
        let _ = FUNCTIONS.set(found);
    }
    invoke as *const () as jlong
}

/// A thread of Rust that the machine knows. Android ends the program if one ends without this.
struct Attached(*mut JavaVM);

impl Drop for Attached {
    fn drop(&mut self) {
        // Windows stops all other threads before the one that ends the program gets here. Java would
        // wait for an answer from them for ever.
        #[cfg(windows)]
        {
            #[link(name = "ntdll")]
            unsafe extern "system" {
                safe fn RtlDllShutdownInProgress() -> u8;
            }
            if RtlDllShutdownInProgress() != 0 {
                return;
            }
        }
        // SAFETY: this thread was attached, and no Java code is left on its stack.
        unsafe {
            ((**self.0).v1_2.DetachCurrentThread)(self.0);
        }
    }
}

thread_local!(static ATTACHED: RefCell<Option<Attached>> = const { RefCell::new(None) });

/// Java on this thread, or nothing once Java or this thread has ended. A thread of Rust stays
/// attached until it ends, because attaching takes far longer than a call.
///
/// # Safety
/// The machine was started in this process.
unsafe fn environment(vm: *mut JavaVM) -> Option<*mut JNIEnv> {
    let mut env: *mut c_void = null_mut();
    // SAFETY: the caller promised the machine.
    unsafe {
        if ((**vm).v1_2.GetEnv)(vm, &raw mut env, JNI_VERSION_1_6) != JNI_OK {
            // An ending thread that gave this up already could never detach again.
            if ATTACHED.try_with(|_| ()).is_err() {
                return None;
            }
            // As a daemon, so that it never keeps the program from ending.
            if ((**vm).v1_4.AttachCurrentThreadAsDaemon)(vm, &raw mut env, null_mut()) != JNI_OK {
                return None;
            }
            ATTACHED.set(Some(Attached(vm)));
        }
    }
    Some(env.cast())
}

/// Runs on whatever thread called the function.
extern "C" fn invoke(slot: u32, length: u32) {
    let Some(functions) = FUNCTIONS.get() else {
        return;
    };
    // SAFETY: the machine is alive while its code is on this stack, and both arguments are ints.
    unsafe {
        let Some(env) = environment(functions.vm) else {
            return;
        };
        let arguments = [
            jvalue {
                i: slot.cast_signed(),
            },
            jvalue {
                i: length.cast_signed(),
            },
        ];
        let jni = &(**env).v1_6;
        (jni.CallStaticVoidMethodA)(env, functions.class, functions.invoke, arguments.as_ptr());
        // The Java side answers for a function that throws. An error of its own must not stay
        // pending while Rust goes on.
        if (jni.ExceptionCheck)(env) {
            (jni.ExceptionClear)(env);
        }
    }
}
