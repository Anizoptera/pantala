package check;

import demo.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import nativeboundary.Later;
import nativeboundary.Library;
import nativeboundary.Route;

/**
 * A program that goes too deep mostly runs out of stack inside this library, because that is its
 * deepest place. Whole calls are made here at every depth where the stack can end. The answers after
 * them must be right, every later answer must come, and closing must leave nothing in Rust.
 */
final class Spent {
  private Spent() {}

  private interface Call {
    void run(TextSearch search, Document document, List<Later<?>> later) throws Exception;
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

  private static String around(TextSearch watch, Call call) throws Exception {
    long before = watch.openDocuments();
    Library library = Client.open();
    TextSearch search = new TextSearch(library);
    Document document = search.openDocument("a\nb").orThrow();
    List<Later<?>> later = new ArrayList<Later<?>>();
    Runnable run =
        () -> {
          try {
            call.run(search, document, later);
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
                String[] names = {"text", "method", "open", "function", "later", "asked"};
                Call[] calls = {
                  (search, document, later) -> search.reverse("ab"),
                  (search, document, later) -> document.append(new byte[3]),
                  (search, document, later) -> search.openDocument("x").orThrow().close(),
                  (search, document, later) -> document.keepLines((line, index) -> true),
                  (search, document, later) -> later.add(document.nextLine()),
                  (search, document, later) -> later.add(search.sumAnswers(new long[] {1, 2}, one -> one)),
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
