package nativeboundary;

import static nativeboundary.Numbers.*;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicIntegerArray;
import java.util.concurrent.locks.ReentrantLock;

/**
 * A native library built with {@code #[calls::export]}. Its services share their objects. Any thread
 * may use it. Close it to let Rust drop everything it keeps for this program.
 */
public final class Library implements AutoCloseable {
  /** Larger answers are read away from the thread that brings them. */
  private static final int LARGE = 16_384;

  private static final int OPEN = 0;
  private static final int CLOSING = 1;
  private static final int CLOSED = 2;

  /**
   * Rust runs Java only where 144 KB are left (stack.rs). Rust without optimization uses about 11
   * before. The rest is for producers whose functions hold much on the stack.
   */
  private static final int NEEDED = 192 << 10;

  /** Who takes an answer that a thread of Rust brings, by the number Rust knows. */
  private static final ConcurrentHashMap<Integer, Library> BROUGHT =
      new ConcurrentHashMap<Integer, Library>();

  private final String file;
  private final String name;
  private Route[] routes = Route.values();
  Executor executor = Shared.EXECUTOR;

  private final Map<String, Service> services = new HashMap<String, Service>();
  /** Any service leads to the port. */
  private volatile Carrier carrier;
  private volatile int port;
  private volatile int phase = OPEN;
  private volatile Throwable stopped;

  /**
   * Calls that were let in and have not ended. Only their sum decides when the port may go. Threads
   * count in different places, far enough apart that they do not slow each other down.
   */
  private final AtomicIntegerArray running = new AtomicIntegerArray(16 * 32);
  /** Calls whose stack ended before they could clean up. The next call does it, or closing. */
  volatile Room untidy;

  /**
   * Calls Rust still answers, by their number. An answer can arrive before its caller has noted the
   * number, and then the event waits here for the caller.
   */
  private final ConcurrentHashMap<Integer, Object> waiting = new ConcurrentHashMap<Integer, Object>();
  /** Cancelled calls whose work has not stopped yet. */
  private final Map<Integer, Service.Pending<?>> leaving = new HashMap<Integer, Service.Pending<?>>();
  /** Held while an event is taken and matched, so that a cancellation never meets one in between. */
  private final ReentrantLock events = new ReentrantLock();
  /** Objects Rust keeps, by the number of their first function. */
  final Set<Integer> kept = Collections.newSetFromMap(new ConcurrentHashMap<Integer, Boolean>());
  /** What Rust asked them and still waits for. */
  // As a plain map, because `keySet()` of the class itself returns a type that Android before 9 lacks.
  final Map<Integer, Lending.Question> asked =
      new ConcurrentHashMap<Integer, Lending.Question>();
  private volatile boolean listening;
  private volatile boolean connected;
  private int bringer;
  /** What the program's own threads have. One of Rust starts without it. */
  private ClassLoader loader;

  private Library(String file, String name) {
    this.file = file;
    this.name = name;
  }

  /** The library in this file. */
  public static Library at(String file) {
    return new Library(new java.io.File(file).getAbsolutePath(), null);
  }

  /**
   * The library {@code System.loadLibrary} finds under this name. On Android that is one in the
   * application itself.
   */
  public static Library named(String name) {
    return new Library(null, name);
  }

  /** What a Rust program holds that started this Java itself. It has no library to load. */
  public static Library inProgram() {
    return new Library(null, null).through(Route.JNI);
  }

  private String place() {
    return file != null ? file : name != null ? name : "in the program";
  }

  /** Try only these, in this order. Call it before the first service is opened. */
  public Library through(Route... routes) {
    requireUnused();
    this.routes = routes.clone();
    return this;
  }

  /**
   * Where functions run that Rust asks for later, and what {@link Later#whenDone} is given. By
   * default those are threads of their own that end when idle.
   */
  public Library on(Executor executor) {
    requireUnused();
    this.executor = executor;
    return this;
  }

  private synchronized void requireUnused() {
    if (carrier != null) throw new IllegalStateException("Decide this before opening a service.");
  }

  /** The way that was chosen, by the class that implements it. */
  @Override
  public String toString() {
    Carrier now = carrier;
    return "Library " + place() + (now == null ? "" : " through " + now.getClass().getName());
  }

  static Thread daemon(String name, Runnable work) {
    Thread thread = new Thread(work, name);
    thread.setDaemon(true);
    return thread;
  }

  private static final class Shared {
    /** Functions may wait for each other, so a fixed number of threads could stop for good. */
    static final Executor EXECUTOR =
        new ThreadPoolExecutor(
            0,
            Integer.MAX_VALUE,
            10,
            TimeUnit.SECONDS,
            new SynchronousQueue<Runnable>(),
            new ThreadFactory() {
              private final AtomicInteger count = new AtomicInteger();

              @Override
              public Thread newThread(Runnable work) {
                return daemon("native-boundary " + count.incrementAndGet(), work);
              }
            });
  }

  // Opening.

  /** For generated code, which gives every service a class of its own. */
  public Service service(Service.Table table) {
    return service(table, false);
  }

  /** An answer that brings an object was let in, so {@code admitted} finds an open port. */
  synchronized Service service(Service.Table table, boolean admitted) {
    if (phase != OPEN && !admitted) throw CallFailed.refused("The library is closed.");
    Service known = services.get(table.symbol);
    if (known != null) return known;
    CallFailed none =
        new CallFailed(
            "No way leads into " + place() + ". Nothing ran.", Effect.NONE, null);
    for (Route route : routes) {
      Carrier found;
      try {
        found = reach(route, table);
      } catch (Throwable absent) {
        // Each way fails in its own words, from a missing class to a missing symbol.
        none.addSuppressed(new CallFailed(route + ": " + absent, Effect.NONE, absent));
        continue;
      }
      // The library adds its protocol to its types. Other types differ by about as much as the numbers.
      double spoken = types(found) - table.types;
      if (spoken != PROTOCOL)
        throw CallFailed.refused(
            spoken > 0 && spoken < 1000
                ? "The library speaks protocol "
                    + (int) spoken
                    + " and this Java archive protocol "
                    + PROTOCOL
                    + ". Take the Rust crate and the archive from one release, then build both again."
                : "The library was built from other source than " + table.name + ". Build both again.");
      if (port == 0) open(found);
      Service service = new Service(this, table, found);
      services.put(table.symbol, service);
      return service;
    }
    throw none;
  }

  private Carrier reach(Route route, Service.Table table) throws Throwable {
    if (route == Route.JNI) {
      Carrier entry = table.entry.load(file, name);
      // Loading finds the file. Only a call finds out whether the methods are in it.
      types(entry);
      return entry;
    }
    String type = route == Route.FOREIGN ? "ForeignCarrier" : "JnaCarrier";
    try {
      java.lang.reflect.Constructor<?> carrier =
          Class.forName("nativeboundary." + type).getDeclaredConstructor(String.class, String.class);
      // A shrunk Android app moves this class to another package and leaves the carrier where it was.
      carrier.setAccessible(true);
      return (Carrier) carrier.newInstance(file == null ? find(name) : file, table.symbol);
    } catch (java.lang.reflect.InvocationTargetException failed) {
      throw failed.getCause();
    }
  }

  /** The file behind a name, for the ways that cannot ask the machine. */
  private static String find(String name) {
    String mapped = System.mapLibraryName(name);
    for (String folder : System.getProperty("java.library.path", "").split(java.io.File.pathSeparator)) {
      java.io.File file = new java.io.File(folder, mapped);
      if (file.isFile()) return file.getAbsolutePath();
    }
    // The loader of the system knows more places.
    return mapped;
  }

  private static double types(Carrier carrier) {
    Room room = Room.take(carrier);
    try {
      return carrier.call(TYPES, room.requestAddress, 0, room.replyAddress, room.capacity);
    } finally {
      room.give();
    }
  }

  private void open(Carrier carrier) {
    Room room = Room.take(carrier);
    try {
      // No signal, because a thread waits here. The last byte says that this host has many threads
      // and reads whole numbers of 64 bits.
      room.request(16).putLong(0).put((byte) 1);
      send(carrier, room, OPEN_PORT, 9);
      port = (int) room.reply.getDouble(0);
      this.carrier = carrier;
    } finally {
      room.give();
    }
  }

  /** Let Rust run functions of this program on the thread that called it. */
  void connect(Carrier by) {
    if (connected) return;
    synchronized (this) {
      if (connected) return;
      Room room = Room.take(by);
      try {
        long address = by.invoker(Functions.class);
        if (address == 0) throw CallFailed.refused("This machine lets no function be called from Rust.");
        loader = Thread.currentThread().getContextClassLoader();
        bringer = Lending.unused();
        BROUGHT.put(bringer, this);
        room.request(13).putLong(address).putInt(bringer).put((byte) (by.callbackCanKill() ? 1 : 0));
        send(by, room, CONNECT, 13);
        connected = true;
      } finally {
        room.give();
      }
    }
  }

  // Calling.

  /** Send a request that lies in the room, and return the length of the reply. */
  int send(Carrier carrier, Room room, int operation, int length) {
    int outcome = exchange(carrier, room, operation, length);
    if (outcome != 0)
      throw new CallFailed(
          text(room), outcome == REFUSED ? Effect.NONE : Effect.UNCERTAIN, null);
    return room.length;
  }

  static String text(Room room) {
    return new String(room.read(room.length), 0, room.length, Names.UTF_8);
  }

  /** The same for any call. Leaves the reply in the room and returns what it is. */
  int exchange(Carrier carrier, Room room, int operation, int length) {
    double packed =
        carrier.call(port << CALL_BITS | operation, room.requestAddress, length, room.replyAddress, room.capacity);
    if (packed != packed) throw CallFailed.refused("The library was built from other source.");
    ((Buffer) room.reply).clear();
    long both = (long) packed;
    int size = (int) (both >> 2);
    if (size > room.capacity) {
      // Rust keeps it for this thread until its next call.
      room.reply(size);
      carrier.call(COLLECT, room.requestAddress, 0, room.replyAddress, room.capacity);
    }
    room.length = size;
    return (int) (both & 3);
  }

  /**
   * Throws where the stack is nearly spent, before anything has changed. A program that goes too deep
   * mostly runs out inside a call, its deepest place. Without this the stack could end between noting
   * a call and clearing that up, and the library would wait for that call for good. Counting frames
   * would not do, because compiled code needs a fraction of the stack for them.
   */
  void requireStack() {
    Carrier by = carrier;
    // Null where the library never loaded, and then no call can be left half done.
    if (by != null && by.call(STACK, 0, 0, 0, 0) < NEEDED)
      throw new StackOverflowError("too little stack is left to call Rust");
  }

  /** Let a call in. Every one that gets past this has to {@link #leave}. */
  int enter() {
    if (untidy != null) tidy();
    int place = (Room.place() & 15) * 32;
    count(place, 1);
    if (phase == OPEN) return place;
    leave(place);
    Throwable cause = stopped;
    throw new CallFailed(
        cause == null ? "The library is closed." : "The library stopped. Open it again.", Effect.NONE, cause);
  }

  void leave(int place) {
    count(place, -1);
    shutIfLast();
  }

  void count(int place, int calls) {
    running.addAndGet(place, calls);
  }

  void shutIfLast() {
    if (phase == CLOSING) shut();
  }

  private synchronized void tidy() {
    for (Room room; (room = untidy) != null; untidy = room.next) room.settle(this);
  }

  /** Refuses new calls now. Rust lets go of everything once the running ones have ended. */
  @Override
  public void close() {
    requireStack();
    synchronized (this) {
      if (phase != OPEN) return;
      phase = CLOSING;
    }
    shut();
  }

  private void shut() {
    if (untidy != null) tidy();
    // Nobody can come in any more, so whoever leaves last finds zero.
    int sum = 0;
    for (int place = 0; place < running.length(); place += 32) sum += running.get(place);
    if (sum != 0) return;
    synchronized (this) {
      if (phase == CLOSED) return;
      phase = CLOSED;
    }
    if (port == 0) return;
    Room room = Room.take(carrier);
    try {
      send(carrier, room, CLOSE_PORT, 0);
    } finally {
      room.give();
    }
    if (connected) BROUGHT.remove(bringer);
    for (Integer object : kept) Lending.forget(this, object);
    for (Integer question : asked.keySet()) withdraw(question);
  }

  void release(int id) {
    // A closed library has let go of everything already.
    if (phase == CLOSED) return;
    Room room = Room.take(carrier);
    try {
      room.request(4).putInt(id);
      send(carrier, room, RELEASE_OBJECT, 4);
    } finally {
      room.give();
    }
  }

  /** Tell Rust that a function it asked for has no answer. */
  void refuse(Carrier carrier, Room room, int question, String reason) {
    byte[] bytes = reason.getBytes(Names.UTF_8);
    room.request(5 + bytes.length).putInt(question).put((byte) 0).put(bytes);
    send(carrier, room, ANSWER, 5 + bytes.length);
  }

  void refuse(int question, String reason) {
    Room room = Room.take(carrier);
    try {
      refuse(carrier, room, question, reason);
    } finally {
      room.give();
    }
  }

  // Answers that come later.

  /** Rust calls this on the thread that has just finished the work of call {@code id}. */
  static void bring(int bringer, int id) {
    Library library = BROUGHT.get(bringer);
    if (library == null) return;
    try {
      Thread here = Thread.currentThread();
      if (here.getContextClassLoader() != library.loader) here.setContextClassLoader(library.loader);
      Room room = Room.take(library.carrier);
      try {
        room.request(5).put((byte) 2).putInt(id);
        library.takeEvent(room, 5);
      } finally {
        room.give();
      }
    } catch (Throwable lost) {
      library.stop(lost);
    }
  }

  /** Start the thread that waits for Rust. It brings whatever the thread that has it cannot. */
  void listen() {
    if (listening) return;
    synchronized (this) {
      if (listening) return;
      try {
        connect(carrier);
      } catch (CallFailed unsupported) {
        // Then the thread below brings every answer.
      }
      daemon("native-boundary answers", new Runnable() {
        @Override
        public void run() {
          try {
            bringAnswers();
          } catch (Throwable lost) {
            stop(lost);
          }
        }
      }).start();
      // A machine without room for one more thread throws above, and the next call tries again.
      listening = true;
    }
  }

  private void bringAnswers() {
    Room room = Room.take(carrier);
    for (; ; ) {
      room.request(2).put((byte) 1).put((byte) 0);
      // Refused once the port is closed.
      if (exchange(carrier, room, NEXT_EVENT, 2) != 0) return;
      do room.request(1).put((byte) 0);
      while (takeEvent(room, 1));
    }
  }

  /** Send the request in the room for an event. Returns false when there is none. */
  private boolean takeEvent(Room room, int asks) {
    byte[] event;
    int length;
    Service.Pending<?> call = null;
    Service.Pending<?> gone = null;
    events.lock();
    try {
      if (exchange(carrier, room, NEXT_EVENT, asks) != 0 || room.length == 0) return false;
      length = room.length;
      event = room.read(length);
      int id = word(event, 4);
      if (event[0] == ASKED) event = Arrays.copyOf(event, length);
      else if (event[0] != FORGOTTEN && event[0] != WITHDRAWN) {
        gone = leaving.remove(id);
        if (gone == null && event[0] != STOPPED) {
          call = (Service.Pending<?>) waiting.remove(id);
          if (call == null) {
            byte[] kept = Arrays.copyOf(event, length);
            call = (Service.Pending<?>) waiting.putIfAbsent(id, kept);
            if (call != null) waiting.remove(id);
          }
        }
      }
    } finally {
      events.unlock();
    }
    // Out here, because these can run code of the program.
    if (gone != null) gone.releaseWork();
    else if (event[0] == ASKED) ask(event);
    else if (event[0] == FORGOTTEN) Lending.forget(this, word(event, 4));
    else if (event[0] == WITHDRAWN) withdraw(word(event, 4));
    else if (call != null) deliver(call, event, length);
    return true;
  }

  private static int word(byte[] event, int at) {
    return event[at] & 255
        | (event[at + 1] & 255) << 8
        | (event[at + 2] & 255) << 16
        | (event[at + 3] & 255) << 24;
  }

  private void ask(byte[] event) {
    int number = word(event, 4);
    // Noted before it runs, because Rust can stop waiting meanwhile.
    Lending.Question question =
        Lending.asked(this, number, word(event, 8), event, 12);
    // Closing withdraws what it finds, and it can have looked just before this question was noted.
    if (phase == CLOSED) withdraw(number);
    try {
      executor.execute(question);
    } catch (Throwable full) {
      // A machine that has no more threads says so with an Error.
      asked.remove(number);
      refuse(number, "The program has no thread to run the function on: " + full);
    }
  }

  private void withdraw(int number) {
    Lending.Question question = asked.remove(number);
    if (question != null) question.withdraw();
  }

  private void deliver(final Service.Pending<?> call, byte[] event, final int length) {
    if (length <= LARGE) {
      call.answer(event, length);
      return;
    }
    final byte[] own = Arrays.copyOf(event, length);
    try {
      executor.execute(new Runnable() {
        @Override
        public void run() {
          call.answer(own, length);
        }
      });
    } catch (Throwable full) {
      call.answer(own, length);
    }
  }

  /** Note who waits for this answer, or hand it over if it came first. */
  void await(int id, Service.Pending<?> call) {
    Object early = waiting.putIfAbsent(id, call);
    if (early != null) {
      waiting.remove(id);
      deliver(call, (byte[]) early, ((byte[]) early).length);
    } else if (stopped != null && waiting.remove(id, call)) call.interrupt(stopped);
  }

  /** Stop a call Rust knows. */
  void cancel(int id, Service.Pending<?> call) {
    boolean started;
    boolean runsOn;
    events.lock();
    try {
      if (waiting.get(id) != call) return;
      Room room = Room.take(carrier);
      try {
        room.request(5).putInt(id).put((byte) 1);
        byte[] reply = room.read(send(carrier, room, CANCEL, 5));
        started = reply[0] != 0;
        runsOn = reply[1] != 0;
      } finally {
        room.give();
      }
      if (started && call.endsItself()) return;
      waiting.remove(id);
      if (runsOn) leaving.put(id, call);
    } finally {
      events.unlock();
    }
    call.cancelled(started, !runsOn);
  }

  /** Nobody brings answers any more, so nobody may wait for one. */
  private void stop(Throwable cause) {
    stopped = cause;
    synchronized (this) {
      if (phase == OPEN) phase = CLOSING;
    }
    for (Object call : waiting.values())
      if (call instanceof Service.Pending && waiting.values().remove(call))
        ((Service.Pending<?>) call).interrupt(cause);
    events.lock();
    try {
      for (Service.Pending<?> call : leaving.values()) call.releaseWork();
      leaving.clear();
    } finally {
      events.unlock();
    }
  }
}
