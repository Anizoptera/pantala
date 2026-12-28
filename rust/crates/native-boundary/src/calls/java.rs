//! What a Java class needs beside the C symbol. The JVM and Android find a native method by the
//! name of its class, and that name holds the fingerprint of the service. A library built from other
//! source therefore fails to link before anything ran, and nobody has to list the services.
//!
//! Requests and replies lie in memory outside the collector's reach. Copying Java arrays through JNI
//! takes several times as long as a small call, and lending them holds the collector up until the
//! function returns.

use std::{cell::RefCell, ffi::c_void, ptr::null_mut, sync::OnceLock};

use jni_sys::{JNI_OK, JNI_VERSION_1_6, JavaVM, jmethodID, jvalue};
pub use jni_sys::{JNIEnv, jclass, jdouble, jint, jlong, jobject};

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

/// The address of a direct buffer, or zero if this machine does not reveal it.
///
/// # Safety
/// Only the Java machine calls this, with its own environment and an object of `ByteBuffer`.
pub unsafe fn address(env: *mut JNIEnv, buffer: jobject) -> jlong {
    // SAFETY: the caller promised both.
    unsafe { ((**env).v1_6.GetDirectBufferAddress)(env, buffer) as jlong }
}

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
        // SAFETY: this thread was attached, and no Java code is left on its stack.
        unsafe {
            ((**self.0).v1_2.DetachCurrentThread)(self.0);
        }
    }
}

thread_local!(static ATTACHED: RefCell<Option<Attached>> = const { RefCell::new(None) });

/// Runs on whatever thread called the function. One of Rust stays attached until it ends, because
/// attaching takes far longer than a call.
extern "C" fn invoke(slot: u32, length: u32) {
    let Some(functions) = FUNCTIONS.get() else {
        return;
    };
    // SAFETY: the machine is alive while its code is on this stack, and both arguments are ints.
    unsafe {
        let mut env: *mut c_void = null_mut();
        let vm = functions.vm;
        if ((**vm).v1_2.GetEnv)(vm, &raw mut env, JNI_VERSION_1_6) != JNI_OK {
            // As a daemon, so that it never keeps the program from ending.
            if ((**vm).v1_4.AttachCurrentThreadAsDaemon)(vm, &raw mut env, null_mut()) != JNI_OK {
                return;
            }
            // A thread that is ending has no place for this any more, and detaches at once.
            let _ = ATTACHED.try_with(|attached| attached.replace(Some(Attached(vm))));
        }
        let env: *mut JNIEnv = env.cast();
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
