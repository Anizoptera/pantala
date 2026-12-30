package nativeboundary;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * A call that runs out of stack gives its room to the next one. The stack ends here at every point
 * of whatever a room or its writer replaces while it grows. Run it interpreted, because compiled code
 * needs so little stack that the end jumps over most of them.
 */
public final class Spent {
  private Spent() {}

  private interface Growth {
    void run();
  }

  private interface Whole {
    boolean holds();
  }

  /** The address of a buffer is a number written into it. */
  private static final class Numbered extends Carrier {
    private long last;

    @Override
    public double call(int call, long request, int length, long reply, int capacity) {
      throw new AssertionError("nothing is called here");
    }

    @Override
    public long address(ByteBuffer direct) {
      // A real one enters native code, which wants more stack than making the buffer did.
      below(100, () -> direct.putLong(0, ++last));
      return last;
    }

    @Override
    public long invoker(Class<?> functions) {
      return 0;
    }
  }

  private static void below(int depth, Growth growth) {
    if (depth == 0) growth.run();
    else below(depth - 1, growth);
  }

  /** Below another frame size, so that two walks together stop at more places. */
  private static void wide(int depth, Growth growth, long a, long b, long c) {
    if (depth == 0) growth.run();
    else wide(depth - 1, growth, b, c, a);
  }

  private static boolean fits(int depth, boolean wide, Growth growth) {
    try {
      if (wide) wide(depth, growth, 1, 2, 3);
      else below(depth, growth);
      return true;
    } catch (StackOverflowError spent) {
      return false;
    }
  }

  /** Make something new, grow it where the stack ends, and look at what is left. */
  private static void walk(String name, Runnable renew, Growth growth, Whole whole) {
    for (int turn = 0; turn < 2; turn++) {
      boolean wide = turn == 1;
      int fits = 0;
      renew.run();
      while (fits(fits + 64, wide, growth)) {
        fits += 64;
        renew.run();
      }
      int failed = 0;
      for (int depth = fits; depth < fits + 128; depth++) {
        renew.run();
        if (!fits(depth, wide, growth)) failed++;
        if (!whole.holds()) throw new AssertionError(name + " is torn after the stack ended");
      }
      if (failed == 0) throw new AssertionError("the stack never ended in " + name);
    }
  }

  private static ValueWriter writer;
  private static Room room;
  private static int size;

  private static void all() {
    Numbered carrier = new Numbered();
    walk(
        "the memory of a writer",
        () -> {
          writer = new ValueWriter();
          while (writer.length < writer.bytes.length) writer.startList();
        },
        () -> writer.startList(),
        () -> {
          writer.clear();
          writer.whole(7);
          return writer.numbers.array() == writer.bytes
              && ByteBuffer.wrap(writer.bytes).order(ByteOrder.LITTLE_ENDIAN).getInt(1) == 7;
        });
    Runnable renew =
        () -> {
          room = Room.take(carrier);
          size = 2 * room.capacity;
        };
    walk(
        "a request",
        renew,
        () -> room.request(size),
        () -> room.request.getLong(0) == room.requestAddress);
    walk(
        "a reply",
        renew,
        () -> room.reply(size),
        () -> room.reply.getLong(0) == room.replyAddress && room.reply.capacity() == room.capacity);
  }

  public static void main(String[] arguments) throws Exception {
    Throwable[] broken = new Throwable[1];
    Thread small =
        new Thread(
            null,
            () -> {
              try {
                all();
              } catch (Throwable failure) {
                broken[0] = failure;
              }
            },
            "small",
            256 << 10);
    small.start();
    small.join();
    if (broken[0] != null) throw new AssertionError(broken[0]);
    System.out.println("PASSED spent stacks");
  }
}
