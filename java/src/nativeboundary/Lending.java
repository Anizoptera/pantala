package nativeboundary;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** The functions of one call, or those of one object that Rust keeps. */
final class Lending {
  /** Every function Rust can run now, by the number Rust knows. */
  private static final ConcurrentHashMap<Integer, Lent> ALL = new ConcurrentHashMap<Integer, Lent>();
  private static final AtomicInteger LAST = new AtomicInteger();

  private final Library library;
  private final Carrier carrier;
  private final String name;
  private final List<Integer> slots = new ArrayList<Integer>(2);
  /** The objects this call handed over, by their first function. */
  private final List<Integer> objects = new ArrayList<Integer>(0);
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
    /** How many functions its object has that Rust keeps, or zero for one lent to a call. */
    final int kept;

    @SuppressWarnings("unchecked")
    Lent(Lending lending, Passed function, Passed.Signature signature, int kept) {
      this.lending = lending;
      this.function = function;
      this.value = (Codec<Object>) signature.value;
      this.arguments = signature.arguments;
      this.kept = kept;
    }

    /** Rust writes {@code ()}, the arguments of a function without any, as null. */
    Object[] read(ValueReader from) {
      try {
        return all(from);
      } catch (Throwable lost) {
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

  /** A number that no function has. */
  static int unused() {
    return LAST.incrementAndGet();
  }

  long lend(Passed function, Passed.Signature signature) {
    if (function == null) throw new Mismatch("pass a function, not null");
    int slot = LAST.incrementAndGet();
    ALL.put(slot, new Lent(this, function, signature, 0));
    slots.add(slot);
    return slot & 0xffffffffL;
  }

  /** Hand over an object. Rust knows it by the number of its first function. */
  long keep(Passed[] functions, Codec<?>[] signatures) {
    // Whoever asks before this returns finds all of them.
    int first = LAST.getAndAdd(functions.length) + 1;
    // Its failures are for Rust to judge, so no call may throw them.
    Lending own = new Lending(library, carrier, name);
    for (int at = 0; at < functions.length; at++)
      ALL.put(
          first + at,
          new Lent(own, functions[at], (Passed.Signature) signatures[at], functions.length));
    objects.add(first);
    library.kept.add(first);
    library.listen();
    return first & 0xffffffffL;
  }

  /** Rust dropped this object, or never got it. It can say so after the call was refused. */
  static void forget(Library library, int first) {
    if (!library.kept.remove(first)) return;
    int count = ALL.get(first).kept;
    for (int slot = first; slot != first + count; slot++) ALL.remove(slot);
  }

  /** The call is over. Where Rust never {@code ran} it, nobody there says that an object is free. */
  void reclaim(boolean ran) {
    for (Integer slot : slots) ALL.remove(slot);
    if (!ran) for (Integer first : objects) forget(library, first);
  }

  /** What a caller sees when its own function failed. */
  void rethrow() {
    if (thrown != null)
      throw new CallFailed("A function passed to " + name + " threw.", Effect.UNCERTAIN, thrown);
  }

  /** Rust calls this through {@link Functions}. Nothing may be thrown through it. */
  static void invoke(int slot, int length) {
    Lent lent = ALL.get(slot);
    if (lent == null) {
      // Otherwise Rust reports that nobody answered.
      Library.bring(slot, length);
      return;
    }
    Lending lending = lent.lending;
    Room room = null;
    try {
      room = Room.take(lending.carrier);
      Object value;
      try {
        room.reply(length);
        lending.carrier.call(Numbers.COLLECT, room.requestAddress, 0, room.replyAddress, room.capacity);
        byte[] bytes = room.read(length);
        value = lent.function.run(lent.read(new ValueReader(bytes, 0, length, lending.library)));
        lending.answer(room, 0, lent.value, value);
      } catch (Throwable failure) {
        if (lending.thrown == null) lending.thrown = failure;
        lending.fail(room, 0, failure);
      }
    } catch (Throwable spent) {
      // Too little stack or memory is left to say so. Rust reports that nobody answered.
      if (lending.thrown == null) lending.thrown = spent;
    } finally {
      if (room != null) room.give();
    }
  }

  /** Rust waits for this answer without a thread. Made where events arrive, and run elsewhere. */
  static Question asked(Library library, int number, int slot, byte[] event, int from) {
    return new Question(library, number, ALL.get(slot), event, from);
  }

  /** One question of Rust and its only answer. Runs where the program's own code may run. */
  static final class Question implements Runnable, Passed.Answer {
    private final Library library;
    private final int number;
    /** Null once nobody lends the function any more. */
    private final Lent lent;
    private final byte[] event;
    private final int from;
    private final AtomicBoolean given = new AtomicBoolean();

    // Guarded by this object.
    private boolean withdrawn;
    private Runnable stop;

    private Question(Library library, int number, Lent lent, byte[] event, int from) {
      this.library = library;
      this.number = number;
      this.lent = lent;
      this.event = event;
      this.from = from;
      if (lent != null && lent.kept != 0) library.asked.put(number, this);
    }

    @Override
    public void run() {
      ValueReader arguments = new ValueReader(event, from, event.length, library);
      if (lent == null) {
        arguments.abandon();
        library.refuse(number, "The call that lent this function has ended.");
        return;
      }
      synchronized (this) {
        if (withdrawn) {
          arguments.abandon();
          return;
        }
      }
      Object[] read;
      try {
        read = lent.read(arguments);
      } catch (Throwable failure) {
        failure(failure);
        return;
      }
      lent.function.start(read, this);
    }

    @Override
    public void value(Object value) {
      if (!mayAnswer()) return;
      Room room = Room.take(lent.lending.carrier);
      try {
        lent.lending.answer(room, number, lent.value, value);
      } catch (Throwable failure) {
        lent.lending.fail(room, number, failure);
      } finally {
        room.give();
      }
    }

    @Override
    public void failure(Throwable failure) {
      if (!mayAnswer()) return;
      Room room = Room.take(lent.lending.carrier);
      try {
        lent.lending.fail(room, number, failure);
      } finally {
        room.give();
      }
    }

    private boolean mayAnswer() {
      if (!given.compareAndSet(false, true)) return false;
      library.asked.remove(number);
      return true;
    }

    @Override
    public void onWithdrawn(Runnable stop) {
      synchronized (this) {
        this.stop = stop;
        if (!withdrawn) return;
      }
      stop.run();
    }

    /** Rust no longer waits for it. */
    void withdraw() {
      Runnable now;
      synchronized (this) {
        withdrawn = true;
        now = stop;
      }
      if (now != null) now.run();
    }

    @Override
    public Executor executor() {
      return library.executor;
    }
  }

  /** Rust takes hold of the objects as the answer arrives, because it reads the answer later. */
  private void answer(Room room, int question, Codec<Object> codec, Object value) {
    ValueWriter writer = room.writer;
    writer.clear();
    writer.library = library;
    try {
      writer.start();
      codec.write(writer, value);
      int named = writer.uses.size();
      int head = 5 + (named == 0 ? 0 : 4 + 4 * named);
      ByteBuffer request = room.request(Math.addExact(head, writer.framed()));
      request.putInt(question).put((byte) (named == 0 ? Numbers.ANSWERED : Numbers.ANSWERED | Numbers.NAMES));
      if (named != 0) {
        request.putInt(named);
        for (RustObject.Hold use : writer.uses) request.putInt(use.id);
      }
      writer.frame(request);
      library.send(carrier, room, Numbers.ANSWER, request.position());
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
    } catch (Throwable broken) {
      return "The function threw a value without a printable message.";
    }
  }
}
