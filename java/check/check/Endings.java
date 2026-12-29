package check;

import static check.Client.require;
import static check.Client.same;

import demo.Advised;
import demo.LifeCycles;
import demo.Thing;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import nativeboundary.CallFailed;
import nativeboundary.Effect;
import nativeboundary.Later;
import nativeboundary.Library;
import nativeboundary.Outcome;
import nativeboundary.RustStream;

/**
 * The laws of {@code scripts/every-ending.mts}, with threads instead of turns. The last one matters
 * only here, because another thread can still be ending a call whose answer has arrived:
 *
 * <ol>
 *   <li>Every call ends.
 *   <li>A function runs once at most. It never ran where the error says {@link Effect#NONE}.
 *   <li>No more run at once than the limit allows, even while cancelled ones still compute.
 *   <li>Once the caller closed what it got, Rust holds nothing, even while the library stays open.
 *   <li>What Rust was given is there when it looks, even if the caller closed it right after.
 *   <li>A call has ended once its answer is here. Closing the library then drops the rest at once.
 *   <li>An object that Rust keeps is interrupted once nobody waits for its answer any more.
 * </ol>
 */
final class Endings {
  private static final int LIMIT = 3;
  private static final AtomicLong LAST = new AtomicLong();

  private Endings() {}

  static void check(Library watching, int rounds) throws Throwable {
    LifeCycles watch = new LifeCycles(watching);
    ExecutorService threads = Executors.newCachedThreadPool();
    for (int seed = 1; seed <= rounds; seed++) {
      Round round = new Round(watch, new Random(seed), threads);
      try {
        round.live();
        // A cancelled function may run on. Closing the library now would hide what it leaves.
        Client.until("Rust let go of everything", () -> {
          List<Long> left = watch.left();
          require(left.get(2) <= LIMIT, left.get(2) + " functions ran at once");
          return left.get(0) == 0 && left.get(1) == 0;
        });
      } catch (Throwable broken) {
        // A freeze says nothing by itself. Where everybody stands does.
        for (Map.Entry<Thread, StackTraceElement[]> one : Thread.getAllStackTraces().entrySet()) {
          System.out.println(one.getKey());
          for (StackTraceElement line : one.getValue()) System.out.println("\tat " + line);
        }
        throw new AssertionError("seed " + seed + ", left " + watch.left(), broken);
      }
      round.library.close();
    }
    threads.shutdown();
    // Threads decide who comes first, so a call that ends too late shows in few of them.
    for (int round = 0; round < 300; round++) {
      Library library = Client.open();
      LifeCycles service = new LifeCycles(library);
      Object held =
          round % 2 == 0
              ? service.work(LAST.incrementAndGet(), 0, thing -> 1).join()
              : service.things(9).read().join();
      library.close();
      List<Long> left = watch.left();
      require(left.get(1) == 0, "round " + round + ": a closed library kept part of " + held);
    }
    // A question can be on its way while the library closes. Whoever answers it must not wait on.
    AtomicLong open = new AtomicLong();
    for (int round = 0; round < 300; round++) {
      Library library = Client.open();
      long number = LAST.incrementAndGet();
      Advised client = new LifeCycles(library).engage(number, (thing, waits) -> {
        thing.close();
        open.incrementAndGet();
        if (Kept.waitsForNobody()) open.decrementAndGet();
        return 1;
      });
      Later<?> call = client.firstAdvice(number);
      long closes = System.nanoTime() + round * 1000;
      while (System.nanoTime() < closes) Thread.yield();
      library.close();
      call.cancel(true);
    }
    Client.until("a closed library withdrew its questions", () -> open.get() == 0);
  }

  private static final class Round {
    final LifeCycles watch;
    final Random random;
    final ExecutorService threads;
    final Library library = Client.open();
    final LifeCycles service = new LifeCycles(library);
    /** Questions that end only once nobody waits for them. */
    final AtomicLong open = new AtomicLong();
    /** Somebody closes the library under the calls. */
    volatile boolean closes;

    Round(LifeCycles watch, Random random, ExecutorService threads) {
      this.watch = watch;
      this.random = random;
      this.threads = threads;
    }

    interface Use<T> {
      void use(T value);
    }

    /** What the end of a call says about the function has to be true. */
    private <T> void ends(long number, Later<T> call, boolean stopped, Use<T> close) {
      T value;
      try {
        value = call.join();
      } catch (CallFailed failure) {
        long runs = watch.runs(number);
        if (failure.effect == Effect.NONE ? runs != 0 : runs > 1)
          throw new AssertionError(failure.effect + " after " + runs + " runs", failure);
        if (failure instanceof CallFailed.Cancelled ? !stopped : !closes) throw failure;
        return;
      }
      close.use(value);
      same(1L, watch.runs(number));
    }

    private static void release(Outcome<List<Thing>, Thing> outcome) {
      if (outcome.ok) for (Thing thing : outcome.value) thing.close();
      else outcome.error.close();
    }

    private static void pause(int choice) throws InterruptedException {
      if (choice == 1) Thread.yield();
      else if (choice > 1) Thread.sleep(choice - 2);
    }

    private Callable<Void> work() {
      long number = LAST.incrementAndGet();
      int turns = random.nextInt(4);
      int how = random.nextInt(5);
      int when = random.nextInt(4);
      boolean stops = random.nextInt(3) == 0;
      return () -> {
        Later<Outcome<List<Thing>, Thing>> call = service.work(number, turns, thing -> {
          thing.close();
          if (how == 0) throw new IllegalStateException("no answer");
          if (how == 2) throw new Client.Unprintable();
          if (how == 1) pause(when);
          return 1;
        });
        if (stops) {
          pause(when);
          call.cancel(true);
        }
        ends(number, call, stops, Round::release);
        return null;
      };
    }

    private Callable<Void> stopLate() {
      long number = LAST.incrementAndGet();
      int when = random.nextInt(4);
      return () -> {
        Later<Thing> call = service.workUntilStopped(number);
        pause(when);
        call.cancel(true);
        ends(number, call, true, Thing::close);
        return null;
      };
    }

    /** Leaves a stream at any place. */
    private Callable<Void> read() {
      int count = random.nextInt(100);
      int most = random.nextInt(80);
      return () -> {
        try (RustStream<Thing> things = service.things(count)) {
          int seen = 0;
          while (seen <= most) {
            List<Thing> ready = things.read().join();
            if (ready.isEmpty()) break;
            for (Thing thing : ready) thing.close();
            seen += ready.size();
          }
        }
        return null;
      };
    }

    private Callable<Void> askObject(Thing kept) {
      return () -> {
        same(kept.number(), kept.numberLater().join());
        return null;
      };
    }

    /** Closes what it gave as soon as it gave it. */
    private Callable<Void> swap() {
      long number = LAST.incrementAndGet();
      int when = random.nextInt(4);
      return () -> {
        Thing given = service.make(number);
        AtomicReference<Thing> offer = new AtomicReference<Thing>();
        Later<Outcome<Long, String>> answer = service.swap(given, offered -> {
          offer.set(offered);
          return offered;
        });
        pause(when);
        given.close();
        same(Outcome.ok(1L), answer.join());
        offer.get().close();
        return null;
      };
    }

    /** Somebody can close the client or stop the question while advice is wanted. */
    private Callable<Void> consult() {
      long number = LAST.incrementAndGet();
      int how = random.nextInt(4);
      int when = random.nextInt(4);
      boolean early = random.nextBoolean();
      boolean stops = random.nextInt(3) == 0;
      return () -> {
        Advised client = service.engage(number, (thing, waits) -> {
          thing.close();
          if (waits) {
            open.incrementAndGet();
            if (Kept.waitsForNobody()) open.decrementAndGet();
            return 1;
          }
          if (how == 0) throw new IllegalStateException("no advice");
          if (how == 2) throw new Client.Unprintable();
          if (how == 1) pause(when);
          return 2;
        });
        Later<Outcome<Long, String>> call = client.firstAdvice(number);
        if (early) client.close();
        if (stops) {
          pause(when);
          call.cancel(true);
        }
        ends(number, call, stops, advice -> require(advice.ok == (how % 2 == 1), "wrong advice"));
        client.close();
        return null;
      };
    }

    /** Work that computes on after it was cancelled keeps every place. */
    private Callable<Void> crowd() {
      // Every third number computes on.
      long first = (LAST.get() / 3 + 1) * 3;
      LAST.set(first + 3 * LIMIT);
      return () -> {
        List<Later<Outcome<List<Thing>, Thing>>> calls = new ArrayList<Later<Outcome<List<Thing>, Thing>>>();
        for (int at = 0; at < LIMIT; at++) calls.add(service.work(first + 3 * at, 0, thing -> 1));
        for (Later<?> call : calls) call.cancel(true);
        for (int at = 0; at < LIMIT; at++) ends(first + 3 * at, calls.get(at), true, Round::release);
        return null;
      };
    }

    /** A closed library refuses whoever comes later, and only that may go wrong. */
    private Callable<Void> unlessClosed(Callable<Void> work) {
      return () -> {
        try {
          return work.call();
        } catch (CallFailed failure) {
          if (!closes || failure.effect != Effect.NONE) throw failure;
          return null;
        }
      };
    }

    void live() throws Throwable {
      Outcome<List<Thing>, Thing> first = service.work(LAST.incrementAndGet(), 0, thing -> 1).join();
      Thing kept = first.value.get(0);
      for (Thing other : first.value.subList(1, 3)) other.close();
      int closesAt = random.nextInt(3) == 0 ? random.nextInt(30) : -1;
      List<Future<Void>> all = new ArrayList<Future<Void>>();
      for (int step = 0; step < 30; step++) {
        if (step == closesAt) {
          closes = true;
          library.close();
          Client.fails(Effect.NONE, () -> service.things(1));
          Client.fails(Effect.NONE, () -> service.workUntilStopped(0).join());
        }
        int kind = random.nextInt(13);
        Callable<Void> next =
            kind < 6
                ? work()
                : kind == 6
                    ? stopLate()
                    : kind == 7 ? read() : kind == 8 ? askObject(kept) : kind == 9 ? crowd() : kind == 10 ? swap() : consult();
        all.add(threads.submit(unlessClosed(next)));
        if (random.nextInt(6) == 0) Thread.sleep(random.nextInt(2));
      }
      for (Future<Void> one : all) one.get(20, TimeUnit.SECONDS);
      kept.close();
      Client.until("Rust withdrew every question that nobody waits for", () -> open.get() == 0);
    }
  }
}
