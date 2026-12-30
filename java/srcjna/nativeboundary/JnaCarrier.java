package nativeboundary;

import com.sun.jna.Callback;
import com.sun.jna.CallbackReference;
import com.sun.jna.CallbackThreadInitializer;
import com.sun.jna.Function;
import com.sun.jna.Native;
import com.sun.jna.NativeLibrary;
import com.sun.jna.Platform;
import com.sun.jna.Pointer;
import java.nio.ByteBuffer;

/** JNA, for a library without native methods for Java on a machine without java.lang.foreign. */
final class JnaCarrier extends Carrier {
  /** What Rust calls. */
  public interface Invoke extends Callback {
    void invoke(int slot, int length);
  }

  private static final boolean ANDROID = Platform.isAndroid();

  /** JNA frees the C function with this object, and Rust may call it as long as the program runs. */
  private static final Invoke INVOKE =
      new Invoke() {
        @Override
        public void invoke(int slot, int length) {
          if (ANDROID) Native.detach(false);
          Functions.invoke(slot, length);
        }
      };

  static {
    // Otherwise JNA makes a thread of Rust known to Java and forgets it again around every call.
    // Android 6 cannot load the class that JNA hands these settings over in, and ends the program.
    // There `invoke` asks to stay known. Only a daemon lets a program end, and Android ends apps itself.
    if (!ANDROID) {
      Native.setCallbackThreadInitializer(INVOKE, new CallbackThreadInitializer(true, false));
    }
  }

  private final Function entry;

  JnaCarrier(String file, String symbol) {
    entry = NativeLibrary.getInstance(file).getFunction(symbol);
  }

  @Override
  public double call(int call, long request, int length, long reply, int capacity) {
    // JNA sends a long as 64 bits. On a 32-bit processor every later argument would then be misread.
    Object[] arguments = {call, new Pointer(request), length, new Pointer(reply), capacity};
    return entry.invokeDouble(arguments);
  }

  @Override
  public long address(ByteBuffer direct) {
    return Pointer.nativeValue(Native.getDirectBufferPointer(direct));
  }

  @Override
  public long invoker(Class<?> functions) {
    return Pointer.nativeValue(CallbackReference.getFunctionPointer(INVOKE));
  }
}
