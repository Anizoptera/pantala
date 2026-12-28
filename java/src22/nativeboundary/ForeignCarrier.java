package nativeboundary;

import java.lang.foreign.Arena;
import java.lang.foreign.FunctionDescriptor;
import java.lang.foreign.Linker;
import java.lang.foreign.MemorySegment;
import java.lang.foreign.SymbolLookup;
import java.lang.foreign.ValueLayout;
import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.nio.ByteBuffer;

/** {@code java.lang.foreign}. It needs nothing in the library but the C function itself. */
final class ForeignCarrier extends Carrier {
  private static final Linker LINKER = Linker.nativeLinker();
  private static final FunctionDescriptor SIGNATURE =
      FunctionDescriptor.of(
          ValueLayout.JAVA_DOUBLE,
          ValueLayout.JAVA_INT,
          ValueLayout.JAVA_LONG,
          ValueLayout.JAVA_INT,
          ValueLayout.JAVA_LONG,
          ValueLayout.JAVA_INT);

  private final MethodHandle entry;

  ForeignCarrier(String file, String symbol) {
    // On Windows x64, Java 22, 24, 25, 26 and 27 end the program inside jvm.dll in most runs where
    // many platform and then virtual threads pass functions to Rust. The same runs pass through JNI
    // and JNA. Suspected: the way compiled Java is called back, since -Xint passes too. A small C
    // program did not show it, so Rust is not ruled out. What else can bring it about is unknown, so
    // this way stays shut for every call. Before opening it, run the threads job of the client there
    // many times.
    if (System.getProperty("os.name").startsWith("Windows"))
      throw new UnsupportedOperationException(
          "Java can crash on Windows when Rust calls a function through java.lang.foreign. Build the"
              + " library with the feature java, or add JNA");
    // Rust threads run code of the library until the program ends, so it stays loaded.
    MemorySegment address =
        SymbolLookup.libraryLookup(file, Arena.global())
            .find(symbol)
            .orElseThrow(
                () -> new UnsatisfiedLinkError("the library has no " + symbol + ". It was built from other source"));
    entry = LINKER.downcallHandle(address, SIGNATURE);
  }

  @Override
  public double call(int call, long request, int length, long reply, int capacity) {
    try {
      return (double) entry.invokeExact(call, request, length, reply, capacity);
    } catch (RuntimeException | Error failure) {
      throw failure;
    } catch (Throwable impossible) {
      throw new AssertionError(impossible);
    }
  }

  @Override
  public long address(ByteBuffer direct) {
    return MemorySegment.ofBuffer(direct).address();
  }

  @Override
  public long invoker(Class<?> functions) {
    try {
      MethodHandle invoke =
          MethodHandles.lookup()
              .findStatic(functions, "invoke", MethodType.methodType(void.class, int.class, int.class));
      return LINKER
          .upcallStub(
              invoke,
              FunctionDescriptor.ofVoid(ValueLayout.JAVA_INT, ValueLayout.JAVA_INT),
              Arena.global())
          .address();
    } catch (ReflectiveOperationException impossible) {
      throw new AssertionError(impossible);
    }
  }
}
