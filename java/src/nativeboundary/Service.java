package nativeboundary;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayDeque;
import java.util.concurrent.atomic.AtomicLong;

/** Runs the calls of one exported module. Generated classes hold one. */
public final class Service {
  /** What generated code knows about a module. */
  public static final class Table {
    final String name;
    final String symbol;
    final double types;
    final Carrier.Entry entry;
    final int limit;

    /** {@code limit} is how many async calls run at once, or zero for any number. */
    public Table(String name, String symbol, double types, int limit, Carrier.Entry entry) {
      this.name = name;
      this.symbol = symbol;
      this.types = types;
      this.limit = limit;
      this.entry = entry;
    }
  }

  /** What a call holds besides its arguments: its answer, its turn and its task in Rust. About. */
  private static final int OVERHEAD = 1024;
  /** Whoever starts calls faster than Rust finishes them would fill the memory of the program. */
  private static final long MOST_INPUT = 256L << 20;

  final Library library;
  private final Carrier carrier;
  private final int limit;
  private final AtomicLong input = new AtomicLong();
  /** Calls that wait for their turn, oldest first. Also guards {@link #active}. */
  private final ArrayDeque<Pending<?>> queue = new ArrayDeque<Pending<?>>();
  private int active;

  Service(Library library, Table table, Carrier carrier) {
    this.library = library;
    this.carrier = carrier;
    limit = table.limit;
  }

  /** Call a function that answers at once. */
  public <T> T call(Call<T> call, Object... arguments) {
    // Rust can also ask an object it kept from an earlier call.
    if (call.lends || !library.kept.isEmpty()) library.requireStack();
    // First, because from `enter` on the library waits for this call, and the stack can end in here.
    Room room = Room.take(carrier);
    room.place = library.enter();
    Lending lending = null;
    boolean entered = false;
    boolean ran = false;
    try {
      if (call.lends) {
        library.connect(carrier);
        lending = new Lending(library, carrier, call.name);
      }
      int length = encode(call, arguments, room, lending);
      ran = entered = true;
      int outcome = library.exchange(carrier, room, call.number, length);
      ran = outcome != Numbers.REFUSED;
      if (lending != null) lending.rethrow();
      ((Buffer) room.reply).limit(room.length);
      return decode(call, outcome, room.reply, room);
    } catch (CallFailed failure) {
      throw failure;
    } catch (Throwable failure) {
      throw new CallFailed(
          call.name + (entered ? " ran, but its answer is lost: " : " did not run: ") + reason(failure),
          entered ? Effect.UNCERTAIN : Effect.NONE,
          failure);
    } finally {
      boolean settled = false;
      try {
        if (lending != null) lending.reclaim(ran);
        room.settle(library);
        settled = true;
      } finally {
        // Storing needs no stack, and a guard would take half as long as a small call.
        if (!settled)
          synchronized (library) {
            room.next = library.untidy;
            library.untidy = room;
          }
      }
      library.shutIfLast();
      room.give();
    }
  }

  private static String reason(Throwable failure) {
    if (failure instanceof NullPointerException) return "null stands where Rust has no word for nothing";
    // Too little stack or memory has no message, only a name.
    return failure instanceof Error ? failure.toString() : failure.getMessage();
  }

  /** Write the request into the room and return its length. */
  @SuppressWarnings("unchecked")
  private int encode(Call<?> call, Object[] arguments, Room room, Lending lending) {
    String takes = call.takes;
    int count = takes.length();
    ValueWriter writer = room.writer;
    writer.library = library;
    writer.lending = lending;
    if (call.singles) {
      ByteBuffer request = room.request(8 * count);
      for (int at = 0; at < count; at++) {
        Object argument = arguments[at];
        // Numbers of objects use all 32 bits.
        double value =
            takes.charAt(at) == 'o'
                ? writer.use((RustObject) argument) & 0xffffffffL
                : ((Codec.Single<Object>) call.arguments[at]).toDouble(argument);
        request.putDouble(8 * at, value);
      }
      return 8 * count;
    }
    if (count == 1 && takes.charAt(0) == 't') {
      byte[] text = ValueWriter.utf8((String) arguments[0]);
      room.request(text.length).put(text);
      return text.length;
    }
    boolean values = call.arrays < count;
    int size = 0;
    if (values) {
      writer.start();
      writer.startList();
      for (int at = 0; at < count; at++) {
        char kind = takes.charAt(at);
        if (kind == 'o') writer.object((RustObject) arguments[at]);
        else if (kind != 'a') ((Codec<Object>) call.arguments[at]).write(writer, arguments[at]);
      }
      writer.endList();
      size = writer.framed();
    }
    if (call.arrays == 0) {
      writer.frame(room.request(size));
      return size;
    }
    // The lengths of the arrays, the arrays and the other values. Each starts at a multiple of eight, so
    // Rust can read numbers in place. A lone array needs no length.
    boolean alone = !values && count == 1;
    int at = alone ? 0 : aligned(4 * call.arrays);
    for (int index = 0; index < count; index++)
      if (takes.charAt(index) == 'a')
        size = Math.addExact(size, aligned(((Codec.Numbers<Object>) call.arguments[index]).size(arguments[index])));
    ByteBuffer request = room.request(Math.addExact(size, at));
    int array = 0;
    for (int index = 0; index < count; index++) {
      if (takes.charAt(index) != 'a') continue;
      Codec.Numbers<Object> codec = (Codec.Numbers<Object>) call.arguments[index];
      int bytes = codec.size(arguments[index]);
      if (!alone) request.putInt(4 * array++, bytes);
      ((Buffer) request).position(at);
      codec.put(arguments[index], request);
      if (alone) return bytes;
      at += aligned(bytes);
    }
    ((Buffer) request).position(at);
    if (values) writer.frame(request);
    return request.position();
  }

  private static int aligned(int length) {
    return Math.addExact(length, 7) & -8;
  }

  /** Read an answer. {@code room} is null for one that came later and lies in an array. */
  @SuppressWarnings("unchecked")
  private <T> T decode(Call<T> call, int outcome, ByteBuffer reply, Room room) {
    int length = reply.remaining();
    if (outcome == 0) {
      Object value;
      switch (call.returns) {
        case '0':
          value = null;
          break;
        case 'n':
          value = ((Codec.Single<Object>) call.value).fromDouble(reply.getDouble(reply.position()));
          break;
        case 'a':
          value = ((Codec.Numbers<Object>) call.value).take(reply);
          break;
        case 'o': {
          int id = (int) (long) reply.getDouble(reply.position());
          // Rust answered None. No object has the number zero.
          value = id == 0 ? null : ((Codecs.ObjectCodec<?>) call.value).wrap.wrap(library, id);
          break;
        }
        case 's':
          value = new RustStream<Object>(this, (int) (long) reply.getDouble(reply.position()), call.read);
          break;
        default: {
          int from = room == null ? reply.arrayOffset() + reply.position() : 0;
          byte[] bytes = room == null ? reply.array() : room.read(length);
          if (call.returns == 't') value = new String(bytes, from, length, Names.UTF_8);
          else value = read(call.value, bytes, from, length);
        }
      }
      return (T) (call.error == null ? value : Outcome.ok(value));
    }
    int from = room == null ? reply.arrayOffset() + reply.position() : 0;
    byte[] bytes = room == null ? reply.array() : room.read(length);
    if (outcome == Numbers.ERROR) return (T) Outcome.error(read(call.error, bytes, from, length));
    String reason = new String(bytes, from, length, Names.UTF_8);
    if (outcome == Numbers.REFUSED) throw CallFailed.refused(call.name + " did not run: " + reason);
    throw new CallFailed(
        call.name + " ran, but its answer is lost: " + reason, Effect.UNCERTAIN, null);
  }

  private Object read(Codec<?> codec, byte[] bytes, int from, int length) {
    ValueReader reader = new ValueReader(bytes, from, from + length, library);
    try {
      Object value = codec.read(reader);
      reader.finish();
      return value;
    } catch (Throwable lost) {
      reader.abandon();
      // Nothing that goes wrong here may say that the function never ran.
      throw new IllegalStateException(reason(lost), lost);
    }
  }

  /** Call an {@code async fn}. Every failure arrives in the answer, so there is one place for it. */
  public <T> Later<T> start(Call<T> call, Object... arguments) {
    library.requireStack();
    Pending<T> pending;
    try {
      pending = new Pending<T>(this, call);
    } catch (CallFailed closed) {
      return Later.failed(library.executor, closed);
    }
    pending.begin(arguments);
    return pending.later;
  }

  /** Let the next call go. The place passes on directly, so a new call never overtakes one. */
  private void pass() {
    for (; ; ) {
      Pending<?> next;
      synchronized (queue) {
        next = queue.poll();
        if (next == null) {
          active--;
          return;
        }
      }
      if (next.go()) return;
    }
  }

  /** A call whose answer comes later. */
  static final class Pending<T> implements Runnable {
    private final Service service;
    private final Call<T> call;
    final Later<T> later;
    private final int place;
    private Lending lending;
    /** What it named, held until its work has ended. */
    private RustObject.Hold[] uses = {};
    /** The request while it waits for its turn. */
    private byte[] request;
    private long holds;
    private boolean hasTurn;

    // Guarded by this object.
    private boolean submitting;
    private boolean unwanted;
    private boolean over;
    /** Zero until Rust gave it a number. */
    private int id;

    Pending(Service service, Call<T> call) {
      this.service = service;
      this.call = call;
      later = new Later<T>(service.library.executor);
      later.cancel = this;
      // Last, because from here the library waits for this call.
      place = service.library.enter();
    }

    boolean endsItself() {
      return (call.flags & Call.ENDS_ITSELF) != 0;
    }

    private boolean limited() {
      return (call.flags & Call.UNLIMITED) == 0;
    }

    void begin(Object[] arguments) {
      Room room = Room.take(service.carrier);
      try {
        if (call.lends) {
          service.library.connect(service.carrier);
          lending = new Lending(service.library, service.carrier, call.name);
        }
        int length = service.encode(call, arguments, room, lending);
        uses = room.writer.uses.toArray(uses);
        room.writer.uses.clear();
        if (limited()) {
          admit(length);
          if (service.limit != 0) {
            synchronized (service.queue) {
              if (service.active == service.limit) {
                request = new byte[length];
                ((Buffer) room.request).clear();
                room.request.get(request);
                service.queue.add(this);
                return;
              }
              service.active++;
              hasTurn = true;
            }
          }
        }
        submit(room, length);
      } catch (Throwable failure) {
        room.writer.giveUses();
        refuse(failure);
      } finally {
        room.give();
      }
    }

    private void refuse(Throwable failure) {
      end(
          null,
          failure instanceof CallFailed
              ? (CallFailed) failure
              : new CallFailed(call.name + " did not run: " + reason(failure), Effect.NONE, failure),
          true);
    }

    /** A call alone may bring any amount, or it could never run. */
    private void admit(int length) {
      long wanted = (long) length + OVERHEAD;
      for (; ; ) {
        long held = service.input.get();
        if (held != 0 && held + wanted > MOST_INPUT)
          throw CallFailed.refused(
              call.name
                  + " did not run: the arguments of calls that have not ended fill "
                  + (MOST_INPUT >> 20)
                  + " MB. Wait for some of them first.");
        if (service.input.compareAndSet(held, held + wanted)) {
          holds = wanted;
          return;
        }
      }
    }

    /** Its turn has come. Returns false if nobody wants it any more. */
    boolean go() {
      byte[] bytes;
      synchronized (this) {
        if (over) return false;
        // From here a cancellation leaves it to us to pass the turn on.
        submitting = true;
        hasTurn = true;
        bytes = request;
        request = null;
      }
      Room room = Room.take(service.carrier);
      try {
        room.request(bytes.length).put(bytes);
        submit(room, bytes.length);
      } catch (Throwable failure) {
        refuse(failure);
      } finally {
        room.give();
      }
      return true;
    }

    private void submit(Room room, int length) {
      // Its caller gets it only after this, or it came from the queue. Nobody else submits it.
      synchronized (this) {
        submitting = true;
      }
      Library library = service.library;
      library.listen();
      int outcome = library.exchange(service.carrier, room, call.number, length);
      if (outcome != 0) {
        String reason = Library.text(room);
        throw new CallFailed(
            call.name + " did not run: " + reason,
            outcome == Numbers.REFUSED ? Effect.NONE : Effect.UNCERTAIN,
            null);
      }
      int number = (int) (long) room.reply.getDouble(0);
      library.await(number, this);
      boolean stop;
      synchronized (this) {
        id = number;
        stop = unwanted;
      }
      if (stop) library.cancel(number, this);
    }

    /** The caller stopped waiting. */
    @Override
    public void run() {
      service.library.requireStack();
      int number;
      synchronized (this) {
        if (over) return;
        if (!submitting) {
          over = true;
          number = -1;
        } else {
          number = id;
          if (number == 0) unwanted = true;
        }
      }
      if (number == -1) {
        // It waits in the queue, or its arguments are being written, and takes no place there.
        synchronized (service.queue) {
          service.queue.remove(this);
        }
        finish(null, new CallFailed.Cancelled(call.name, false), true);
      } else if (number != 0) service.library.cancel(number, this);
    }

    /** What Rust answered. The payload starts at the eighth byte. */
    void answer(byte[] event, int length) {
      int outcome = event[1];
      T value = null;
      CallFailed failure = null;
      try {
        ByteBuffer reply = ByteBuffer.wrap(event, 8, length - 8).slice().order(ByteOrder.nativeOrder());
        value = service.decode(call, outcome, reply, null);
      } catch (CallFailed lost) {
        failure = lost;
      } catch (Throwable lost) {
        failure =
            new CallFailed(
                call.name + " ran, but its answer is lost: " + reason(lost), Effect.UNCERTAIN, lost);
      }
      end(value, failure, true);
    }

    void cancelled(boolean started, boolean workEnded) {
      end(null, new CallFailed.Cancelled(call.name, started), workEnded);
    }

    void interrupt(Throwable cause) {
      end(null, new CallFailed(call.name + " was interrupted.", Effect.UNCERTAIN, cause), true);
    }

    private void end(T value, CallFailed failure, boolean workEnded) {
      synchronized (this) {
        if (over) return;
        over = true;
      }
      finish(value, failure, workEnded);
    }

    private void finish(T value, CallFailed failure, boolean workEnded) {
      if (lending != null) lending.reclaim(failure == null || failure.effect != Effect.NONE);
      if (workEnded) releaseWork();
      try {
        // Before its caller knows, who may close the library next and expects nothing to be left.
        service.library.leave(place);
      } finally {
        later.end(value, failure);
      }
    }

    /** Rust has dropped the work, so what it used is free. */
    void releaseWork() {
      for (RustObject.Hold use : uses) use.give();
      if (holds != 0) service.input.addAndGet(-holds);
      if (hasTurn) service.pass();
    }
  }
}
