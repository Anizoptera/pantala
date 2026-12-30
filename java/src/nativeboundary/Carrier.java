package nativeboundary;

import java.nio.ByteBuffer;

/**
 * One way to reach the single C function of a service. JNI, {@code java.lang.foreign} and JNA each
 * implement only this. Everything else exists once above it.
 */
public abstract class Carrier {
  /** Loads the library through JNI. Generated beside each service. */
  public interface Entry {
    /** The file, or else the name. Without either Rust registered the methods already. */
    Carrier load(String file, String name);
  }

  /** The reply length times four plus the outcome. Both addresses come from {@link #address}. */
  public abstract double call(int call, long request, int length, long reply, int capacity);

  /** Where the memory of a direct buffer starts. */
  public abstract long address(ByteBuffer direct);

  /** Whether the program ends when the stack has no room for a function that Rust calls. */
  boolean callbackCanKill() {
    return false;
  }

  /** A C function that runs {@code static void invoke(int, int)} of this class. */
  public abstract long invoker(Class<?> functions);
}
