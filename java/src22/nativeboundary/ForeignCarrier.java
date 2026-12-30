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
    // The signature passes addresses as 64-bit numbers. JNA passes them at the width of the machine.
    if (ValueLayout.ADDRESS.byteSize() != 8)
      throw new UnsatisfiedLinkError("java.lang.foreign is used on 64-bit machines only");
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
  boolean callbackCanKill() {
    return true;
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
