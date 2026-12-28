package nativeboundary;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/** The functions of one call. */
final class Lending {
  /** Every function Rust can run now, by the number Rust knows. */
  private static final ConcurrentHashMap<Integer, Lent> ALL = new ConcurrentHashMap<Integer, Lent>();
  private static final AtomicInteger LAST = new AtomicInteger();

  private final Library library;
  private final Carrier carrier;
  private final String name;
  private final List<Integer> slots = new ArrayList<Integer>(2);
  /** What the first of them threw. Its caller gets it back. */
  volatile Throwable thrown;

  Lending(Library library, Carrier carrier, String name) {
    this.library = library;
    this.carrier = carrier;
    this.name = name;
  }

  private static final class Lent {
    final Lending lending;
    final Passed function;
    final Codec<Object> value;
    final Codec<?>[] arguments;

    @SuppressWarnings("unchecked")
    Lent(Lending lending, Passed function, Codec<?> value, Codec<?>[] arguments) {
      this.lending = lending;
      this.function = function;
      this.value = (Codec<Object>) value;
      this.arguments = arguments;
    }

    /** Rust writes {@code ()}, the arguments of a function without any, as null. */
    Object[] read(ValueReader from) {
      try {
        return all(from);
      } catch (RuntimeException lost) {
        from.abandon();
        throw lost;
      }
    }

    private Object[] all(ValueReader from) {
      Object[] all = new Object[arguments.length];
      if (all.length == 0 && from.none()) return all;
      from.startList();
      for (int at = 0; at < all.length; at++) {
        if (!from.more()) throw new Mismatch("Rust passed fewer arguments than it declares");
        all[at] = arguments[at].read(from);
      }
      if (from.more()) throw new Mismatch("Rust passed more arguments than it declares");
      return all;
    }
  }

  long lend(Passed function, Codec<?> value, Codec<?>[] arguments) {
    if (function == null) throw new Mismatch("pass a function, not null");
    int slot = LAST.incrementAndGet();
    ALL.put(slot, new Lent(this, function, value, arguments));
    slots.add(slot);
    return slot & 0xffffffffL;
  }

  void reclaim() {
    for (Integer slot : slots) ALL.remove(slot);
  }

  /** What a caller sees when its own function failed. */
  void rethrow() {
    if (thrown != null)
      throw new CallFailed("A function passed to " + name + " threw.", Effect.UNCERTAIN, thrown);
  }

  /** Rust calls this through {@link Functions}. Nothing may be thrown through it. */
  static void invoke(int slot, int length) {
    Lent lent = ALL.get(slot);
    // Rust reports that nobody answered.
    if (lent == null) return;
    Lending lending = lent.lending;
    Room room = Room.take(lending.carrier);
    try {
      Object value;
      try {
        room.reply(length);
        lending.carrier.call(Library.COLLECT, room.requestAddress, 0, room.replyAddress, room.capacity);
        byte[] bytes = room.read(length);
        value = lent.function.run(lent.read(ValueReader.of(bytes, 0, length, lending.library)));
        lending.answer(room, 0, lent.value, value);
      } catch (Throwable failure) {
        if (lending.thrown == null) lending.thrown = failure;
        lending.fail(room, 0, failure);
      }
    } finally {
      room.give();
    }
  }

  /** Rust waits for this answer without a thread. Runs where the program's own code may run. */
  static void ask(final Library library, final int question, int slot, byte[] event, int from) {
    final Lent lent = ALL.get(slot);
    ValueReader arguments = ValueReader.of(event, from, event.length, library);
    if (lent == null) {
      arguments.abandon();
      library.refuse(question, "The call that lent this function has ended.");
      return;
    }
    Passed.Answer answer =
        new Passed.Answer() {
          private final java.util.concurrent.atomic.AtomicBoolean given =
              new java.util.concurrent.atomic.AtomicBoolean();

          @Override
          public void value(Object value) {
            if (!given.compareAndSet(false, true)) return;
            Room room = Room.take(lent.lending.carrier);
            try {
              lent.lending.answer(room, question, lent.value, value);
            } catch (RuntimeException failure) {
              lent.lending.fail(room, question, failure);
            } finally {
              room.give();
            }
          }

          @Override
          public void failure(Throwable failure) {
            if (!given.compareAndSet(false, true)) return;
            Room room = Room.take(lent.lending.carrier);
            try {
              lent.lending.fail(room, question, failure);
            } finally {
              room.give();
            }
          }
        };
    Object[] read;
    try {
      read = lent.read(arguments);
    } catch (RuntimeException failure) {
      answer.failure(failure);
      return;
    }
    lent.function.start(read, answer);
  }

  private static final int ANSWERED = 1;
  /** The numbers of objects follow, and how many. */
  private static final int NAMES = 4;

  /** Rust takes hold of the objects as the answer arrives, because it reads the answer later. */
  private void answer(Room room, int question, Codec<Object> codec, Object value) {
    ValueWriter writer = room.writer;
    writer.clear();
    writer.library = library;
    try {
      codec.write(writer, value);
      int named = writer.uses.size();
      int head = 5 + (named == 0 ? 0 : 4 + 4 * named);
      ByteBuffer request = room.request(Math.addExact(head, writer.framed()));
      request.putInt(question).put((byte) (named == 0 ? ANSWERED : ANSWERED | NAMES));
      if (named != 0) {
        request.putInt(named);
        for (RustObject.Hold use : writer.uses) request.putInt(use.id);
      }
      writer.frame(request);
      library.send(carrier, room, Library.ANSWER, request.position());
    } finally {
      writer.giveUses();
    }
  }

  private void fail(Room room, int question, Throwable failure) {
    library.refuse(carrier, room, question, describe(failure));
  }

  private static String describe(Throwable failure) {
    try {
      return String.valueOf(failure);
    } catch (RuntimeException broken) {
      return "The function threw a value without a printable message.";
    }
  }
}
