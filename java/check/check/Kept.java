package check;

import static check.Client.fails;
import static check.Client.list;
import static check.Client.library;
import static check.Client.require;
import static check.Client.same;
import static check.Client.says;
import static check.Client.shapes;
import static check.Client.until;

import demo.Adviser;
import demo.Advised;
import demo.Bird;
import demo.LifeCycles;
import demo.Listener;
import demo.Radio;
import demo.Shapes;
import demo.Shelf;
import demo.ShelfError;
import demo.Thing;
import demo.Title;
import java.lang.ref.WeakReference;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;
import nativeboundary.Effect;
import nativeboundary.Library;
import nativeboundary.Outcome;

/** Objects of the program that Rust keeps. */
final class Kept {
  /** The law of endings counts the runs of the numbers it draws, from one on. */
  private static final long OWN_RUNS = 1_000_000;

  private Kept() {}

  private static class Titles implements Shelf {
    final Map<BigInteger, Title> titles = new ConcurrentHashMap<BigInteger, Title>();
    final List<String> greeted = new CopyOnWriteArrayList<String>();
    volatile String name = "novels";

    @Override
    public Outcome<Title, ShelfError> load(BigInteger id) throws Exception {
      if (id.intValue() == 13) throw new IllegalStateException("no luck");
      return Outcome.ok(titles.get(id));
    }

    @Override
    public Outcome<Void, ShelfError> store(BigInteger id, Title title) {
      if (titles.size() == 2) return Outcome.error(new ShelfError.Full(2));
      titles.put(id, title);
      return Outcome.ok(null);
    }

    @Override
    public void opened(Bird by) {
      greeted.add(by.name());
      by.close();
    }

    @Override
    public String label() {
      if (name == null) throw new IllegalStateException("no label");
      return name;
    }
  }

  static void check() throws Throwable {
    Titles titles = new Titles();
    same(false, shapes.hasShelf(null));
    same(true, shapes.hasShelf(titles));
    fails(Effect.NONE, () -> shapes.openLibrary(null));
    fails(Effect.NONE, () -> shapes.openNothing(titles, 256));
    same("no library among 3", shapes.openNothing(titles, 3).error);

    demo.Library rust = shapes.openLibrary(titles).orThrow();
    BigInteger largest = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    same(Outcome.ok(null), rust.rename(largest, "Emma").join());
    same(Outcome.ok(new Title("Emma", new byte[] {1, 2, 3})), rust.rename(largest, "Persuasion").join());
    // Its own error arrives as it is, and one that it threw in the form Rust gives it.
    same(Outcome.ok(null), rust.rename(BigInteger.ONE, "Sanditon").join());
    same(Outcome.error(new ShelfError.Full(2)), rust.rename(BigInteger.TEN, "x").join());
    Outcome<Title, ShelfError> broken = rust.rename(BigInteger.valueOf(13), "x").join();
    says("no luck", new Exception(((ShelfError.Broken) broken.error).value));
    same(Outcome.ok(null), rust.welcome("robin").join());
    same(list("robin"), titles.greeted);
    // Rust judges a failure here too, although its caller waits for this very call.
    same(Outcome.ok("novels"), rust.label());
    titles.name = null;
    says("no label", new Exception(rust.label().error));
    rust.close();

    // Rust takes the first answer, and whoever still works on the other one is interrupted.
    // One that had not begun would never run, so the answer waits until it has.
    CountDownLatch began = new CountDownLatch(1);
    AtomicBoolean stopped = new AtomicBoolean();
    demo.Library asks = shapes.openLibrary(new Titles() {
      @Override
      public Outcome<Title, ShelfError> load(BigInteger id) throws Exception {
        if (id.intValue() == 1) {
          began.countDown();
          stopped.set(waitsForNobody());
        } else began.await();
        return Outcome.ok(null);
      }
    }).orThrow();
    same(Outcome.ok(null), asks.firstOfTwo().join());
    until("the other question was withdrawn", stopped::get);
    asks.close();
    listens();
    forgets();
  }

  /** Whether somebody interrupted it, as Rust does once it no longer wants the answer. */
  static boolean waitsForNobody() {
    try {
      for (int looks = 0; looks < 10_000; looks++) Thread.sleep(1);
      return false;
    } catch (InterruptedException wanted) {
      return true;
    }
  }

  /** Rust tells it something while no call runs, for as long as it wants to know. */
  private static void listens() throws Throwable {
    List<Long> heard = new CopyOnWriteArrayList<Long>();
    Listener listener = number -> {
      heard.add(number);
      return number < 3;
    };
    Radio radio = shapes.tune(listener, 1);
    until("it heard enough", () -> !radio.isOn());
    same(list(0L, 1L, 2L, 3L), heard);
    radio.close();

    // Closing the library ends a question that nobody would ever answer.
    Library own = Client.open();
    CountDownLatch asked = new CountDownLatch(1);
    AtomicBoolean stopped = new AtomicBoolean();
    Radio silent = new Shapes(own).tune(number -> {
      asked.countDown();
      stopped.set(waitsForNobody());
      return false;
    }, 1);
    asked.await();
    own.close();
    until("the open question ended with its library", stopped::get);
    silent.close();
  }

  /** What Rust dropped, or refused before it read it, is garbage here, even in an open library. */
  private static void forgets() throws Throwable {
    LifeCycles service = new LifeCycles(library);
    List<WeakReference<Adviser>> all = new ArrayList<WeakReference<Adviser>>();
    for (int at = 0; at < 50; at++) all.add(new WeakReference<Adviser>(engaged(service, at)));
    until("the program forgot what Rust dropped", () -> {
      Client.collect();
      int left = 0;
      for (WeakReference<Adviser> one : all) if (one.get() != null) left++;
      return left <= 2;
    });
  }

  private static Adviser engaged(LifeCycles service, int at) throws Throwable {
    Adviser adviser = new Adviser() {
      @Override
      public long advise(Thing thing, boolean waits) {
        thing.close();
        return waits && !waitsForNobody() ? 0 : 2;
      }
    };
    if (at % 2 == 1) fails(Effect.NONE, () -> service.engage(1L << 32, adviser));
    else
      try (Advised client = service.engage(at, adviser)) {
        same(Outcome.ok(2L), client.firstAdvice(OWN_RUNS + at).join());
      }
    return adviser;
  }
}
