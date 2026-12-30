package nativeboundary;

import java.lang.ref.PhantomReference;
import java.lang.ref.ReferenceQueue;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Stands for an object that lives in Rust. Close it to let Rust drop the object now. The collector
 * does it otherwise, once nothing here refers to it.
 */
public abstract class RustObject implements AutoCloseable {
  final Hold hold;

  /** Runs the methods of the object. */
  protected static Service service(Library library, Service.Table table) {
    return library.service(table, true);
  }

  protected RustObject(Library library, int id) {
    hold = new Hold(library, id, getClass().getSimpleName());
    Forgotten.watch(this);
  }

  /** Calls that already started finish. Closing again changes nothing. */
  @Override
  public void close() {
    hold.library.requireStack();
    hold.close();
  }

  @Override
  public String toString() {
    return hold.type + "#" + Integer.toUnsignedLong(hold.id);
  }

  /** What outlives the object that stands for it. */
  static final class Hold {
    final Library library;
    final int id;
    final String type;
    /** Twice the calls that use it, plus one once it was closed. */
    private final AtomicInteger state = new AtomicInteger();

    Hold(Library library, int id, String type) {
      this.library = library;
      this.id = id;
      this.type = type;
    }

    /**
     * A call holds what it names until it has ended. Rust looks for the object only when it starts
     * the call, and by then another thread or the collector may have let go of it.
     */
    void take(Library by) {
      if (library != by) throw CallFailed.refused("This " + type + " belongs to another opened library.");
      for (; ; ) {
        int now = state.get();
        if ((now & 1) == 1) throw CallFailed.refused("This " + type + " is closed.");
        if (state.compareAndSet(now, now + 2)) return;
      }
    }

    void give() {
      if (leave()) library.release(id);
    }

    /** Whether it was the last call of a closed object, which Rust can drop now. */
    boolean leave() {
      return state.addAndGet(-2) == 1;
    }

    void close() {
      for (; ; ) {
        int now = state.get();
        if ((now & 1) == 1) return;
        if (!state.compareAndSet(now, now + 1)) continue;
        if (now == 0) library.release(id);
        return;
      }
    }
  }

  /** Android has no Cleaner before version 13, and Java has none before 9. */
  private static final class Forgotten extends PhantomReference<RustObject> {
    private static final ReferenceQueue<RustObject> QUEUE = new ReferenceQueue<RustObject>();
    /** A reference that is itself forgotten never reports. */
    private static final Set<Forgotten> ALL =
        Collections.newSetFromMap(new ConcurrentHashMap<Forgotten, Boolean>());

    static {
      Library.daemon("native-boundary objects", new Runnable() {
        @Override
        public void run() {
          for (; ; ) {
            try {
              Forgotten forgotten = (Forgotten) QUEUE.remove();
              ALL.remove(forgotten);
              forgotten.hold.close();
            } catch (InterruptedException interrupted) {
              // Nobody may end this thread. The next object still needs it.
            } catch (Throwable lost) {
              // The library is gone, and the object with it. Without memory only this one stays.
            }
          }
        }
      }).start();
    }

    private final Hold hold;

    private Forgotten(RustObject object) {
      super(object, QUEUE);
      hold = object.hold;
    }

    static void watch(RustObject object) {
      ALL.add(new Forgotten(object));
    }
  }
}
