package check;

import demo.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import nativeboundary.Later;
import nativeboundary.Library;
import nativeboundary.Outcome;
import nativeboundary.Route;
import nativeboundary.RustStream;

/**
 * A program that goes too deep mostly runs out of stack inside this library, because that is its
 * deepest place. Whole calls are made here at every depth where the stack can end. The answers after
 * them must be right, every later answer must come, and closing must leave nothing in Rust.
 */
final class Spent {
  private Spent() {}

  private interface Call {
    void run(List<Later<?>> later) throws Exception;
  }

  /** Makes one call with a library of its own. */
  private interface Kind {
    Call begin(Library library) throws Exception;
  }

  private interface OnDocument {
    void run(TextSearch search, Document document, List<Later<?>> later) throws Exception;
  }

  private static Kind on(OnDocument call) {
    return library -> {
      TextSearch search = new TextSearch(library);
      Document document = search.openDocument("a\nb").orThrow();
      return later -> call.run(search, document, later);
    };
  }

  /** What began long before the stack ended, one for each call of the first descents. */
  private static final int EARLY = 3000;

  /** Whatever refused there changed nothing, so it can be done again. */
  private static <T> Call early(List<T> all, java.util.function.Consumer<T> end) {
    java.util.concurrent.atomic.AtomicInteger next = new java.util.concurrent.atomic.AtomicInteger();
    again = () -> all.forEach(end);
    return later -> {
      int at = next.getAndIncrement();
      if (at < all.size()) end.accept(all.get(at));
    };
  }

  private static Runnable again;

  private static Call closing(Library library) {
    TextSearch search = new TextSearch(library);
    List<Document> open = new ArrayList<Document>();
    for (int at = 0; at < EARLY; at++) open.add(search.openDocument("x").orThrow());
    return early(open, Document::close);
  }

  private static Call streams(Library library) {
    TextSearch search = new TextSearch(library);
    List<RustStream<Long>> open = new ArrayList<RustStream<Long>>();
    for (int at = 0; at < EARLY; at++) open.add(search.countUp(9).orThrow());
    return early(open, RustStream::close);
  }

  private static Call cancelling(Library library) {
    TokioTools tools = new TokioTools(library);
    waiting = new ArrayList<Later<?>>();
    for (int at = 0; at < EARLY; at++) waiting.add(tools.waitForever());
    return early(waiting, one -> one.cancel(true));
  }

  private static List<Later<?>> waiting;

  /** The first wrong answer of the calls that had one. */
  private static volatile Object wrong;

  /** The call takes nothing, and still Rust runs a function of the program on this stack. */
  private static Call asking(Library library) {
    demo.Library shelves = new Shapes(library).openLibrary(new Kept.Titles()).orThrow();
    return later -> {
      Object label = shelves.label();
      if (!Outcome.ok("novels").equals(label)) wrong = label;
    };
  }

  private static Call kept(Library library) {
    LifeCycles service = new LifeCycles(library);
    return later -> {
      Advised advised =
          service.engage(
              1,
              (thing, waits) -> {
                thing.close();
                return 2;
              });
      later.add(advised.firstAdvice(1));
      advised.close();
    };
  }

  /** This many calls in a row that had room show that the end is behind. */
  private static final int ROOM = 100;

  private static int ended;
  private static int fitted;
  private static Throwable last;

  /** Go down until the stack ends, then call once from every frame on the way back. */
  private static void below(Runnable call) {
    try {
      below(call);
    } catch (StackOverflowError end) {
      // Every frame above it goes on from here.
    }
    if (fitted >= ROOM) return;
    try {
      call.run();
      fitted++;
    } catch (Throwable failed) {
      last = failed;
      fitted = 0;
      ended++;
    }
  }

  private static String around(TextSearch watch, Kind kind) throws Exception {
    long before = watch.openDocuments();
    Library library = Client.open();
    TextSearch search = new TextSearch(library);
    wrong = null;
    again = null;
    waiting = null;
    Call call = kind.begin(library);
    List<Later<?>> later = new ArrayList<Later<?>>();
    Runnable run =
        () -> {
          try {
            call.run(later);
          } catch (Exception failed) {
            // What it says is checked elsewhere.
          }
        };
    ended = fitted = 0;
    below(run);
    String broken = "";
    if (ended == 0) broken += " no call met the end;";
    if (fitted < ROOM) broken += " no call had room again: " + last + ";";
    if (!"cba".equals(search.reverse("abc"))) broken += " wrong answer;";
    if (again != null) {
      again.run();
      if (waiting != null) later.addAll(waiting);
      for (int look = 0; look < 1000 && watch.openDocuments() + watch.counted().get(1) > before; look++) Thread.sleep(1);
      if (watch.openDocuments() + watch.counted().get(1) > before) broken += " closing again did not close;";
    }
    if (wrong != null) broken += " wrong answer: " + wrong + ";";
    int never = 0;
    for (Later<?> one : later) {
      try {
        one.get(never > 0 ? 1 : 2000, TimeUnit.MILLISECONDS);
      } catch (TimeoutException waiting) {
        never++;
      } catch (Exception failed) {
        // An end as well.
      }
    }
    if (never > 0) broken += " " + never + " of " + later.size() + " answers never came;";
    // It takes the document along, but only once it sees that no call is inside any more.
    library.close();
    for (int look = 0; look < 100 && watch.openDocuments() > before; look++) {
      System.gc();
      Thread.sleep(10);
    }
    long left = watch.openDocuments() - before;
    return left > 0 ? broken + " " + left + " documents stay in Rust;" : broken;
  }

  public static void main(String[] arguments) throws Exception {
    Client.file = arguments[0];
    Client.route = Route.valueOf(arguments[1]);
    StringBuilder broken = new StringBuilder();
    Thread small =
        new Thread(
            null,
            () -> {
              try (Library library = Client.open()) {
                TextSearch watch = new TextSearch(library);
                String[] names = {
                  "text", "method", "open", "function", "later", "asked", "reading", "asking", "kept", "closing", "streams", "cancelling"
                };
                Kind[] calls = {
                  on((search, document, later) -> search.reverse("ab")),
                  on((search, document, later) -> document.append(new byte[3])),
                  on((search, document, later) -> search.openDocument("x").orThrow().close()),
                  on((search, document, later) -> document.keepLines((line, index) -> true)),
                  on((search, document, later) -> later.add(document.nextLine())),
                  on((search, document, later) -> later.add(search.sumAnswers(new long[] {1, 2}, one -> one))),
                  on((search, document, later) -> later.add(search.countUp(9).orThrow().read())),
                  Spent::asking,
                  Spent::kept,
                  Spent::closing,
                  Spent::streams,
                  Spent::cancelling,
                };
                for (int at = 0; at < calls.length; at++) {
                  String found = around(watch, calls[at]);
                  if (!found.isEmpty()) broken.append('\n').append(names[at]).append(':').append(found);
                }
              } catch (Throwable failure) {
                broken.append('\n').append(failure);
              }
            },
            "small",
            512 << 10);
    small.start();
    small.join();
    System.out.println((broken.length() == 0 ? "PASSED" : "FAILED") + " spent calls" + broken);
    if (broken.length() != 0) System.exit(1);
  }
}
