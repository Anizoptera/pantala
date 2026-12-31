package check;

import demo.*;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import nativeboundary.CallFailed;
import nativeboundary.Effect;
import nativeboundary.Later;
import nativeboundary.Library;
import nativeboundary.Outcome;
import nativeboundary.Peek;
import nativeboundary.Route;
import nativeboundary.RustStream;
import nativeboundary.Same;
import nativeboundary.Tuples;

/** Asks everything of a real library, through one way into it. Arguments: the file and the way. */
public final class Client {
  interface Job {
    void run() throws Throwable;
  }

  static String file;
  static Route route;
  static Library library;
  static Shapes shapes;
  static TextSearch search;
  static DocumentTools documents;

  static Library open() {
    return Library.at(file).through(route);
  }

  static void same(Object expected, Object found) {
    if (!Same.same(expected, found))
      throw new AssertionError("expected " + Same.text(expected) + " but found " + Same.text(found));
  }

  static void require(boolean holds, String what) {
    if (!holds) throw new AssertionError(what);
  }

  /** The call fails and says this about what it did. */
  static CallFailed fails(Effect effect, Job job) throws Throwable {
    try {
      job.run();
    } catch (CallFailed failure) {
      if (failure.effect != effect) throw new AssertionError("not " + effect, failure);
      return failure;
    }
    throw new AssertionError("this did not fail");
  }

  static void says(String part, Throwable failure) {
    if (!String.valueOf(failure.getMessage()).contains(part))
      throw new AssertionError("no word of \"" + part + "\"", failure);
  }

  /**
   * Something another thread does. A program that never does it is frozen. This counts its own looks
   * and not the time, because a machine that stood still says nothing about the library.
   */
  static void until(String what, Callable<Boolean> holds) throws Exception {
    for (int looks = 0; !holds.call(); looks++) {
      if (looks == 10_000) throw new AssertionError("frozen before " + what);
      Thread.sleep(1);
    }
  }

  private static void until(String what, CountDownLatch opened) throws Exception {
    until(what, () -> opened.getCount() == 0);
  }

  @SafeVarargs
  @SuppressWarnings("varargs")
  static <T> List<T> list(T... items) {
    return Arrays.asList(items);
  }

  static Map<String, Object> record(Object... pairs) {
    Map<String, Object> all = new LinkedHashMap<String, Object>();
    for (int at = 0; at < pairs.length; at += 2) all.put((String) pairs[at], pairs[at + 1]);
    return all;
  }

  // Values.

  static void numbers() throws Throwable {
    Random random = new Random(1);
    List<Double> numbers = new ArrayList<Double>();
    for (double edge : new double[] {0, 0.5, 127, 128, 255, 256, 1L << 31, 1L << 32, 1L << 53, 1e300, 5e-324})
      Collections.addAll(numbers, edge, -edge, edge - 1, edge + 1);
    Collections.addAll(numbers, Double.MAX_VALUE, 0.1, Double.NaN, Double.POSITIVE_INFINITY);
    while (numbers.size() < 2000) numbers.add(Double.longBitsToDouble(random.nextLong()));
    for (double number : numbers) {
      same(number, shapes.sameNumber(number));
      float small = (float) number;
      // Refused as JavaScript refuses it.
      if (Float.isNaN(small) || Float.isInfinite(small)) fails(Effect.NONE, () -> shapes.sameShort(small));
      else same(small, shapes.sameShort(small));
    }
    for (long edge : new long[] {0, 1, 255, 1L << 32, (1L << 53) - 1}) {
      same(edge, shapes.sameSigned(edge));
      same(-edge, shapes.sameSigned(-edge));
      same(edge, shapes.sameNatural(edge));
    }
    same(255, shapes.sameByte(255));
    fails(Effect.NONE, () -> shapes.sameByte(256));
    fails(Effect.NONE, () -> shapes.sameByte(-1));
    fails(Effect.NONE, () -> shapes.sameNatural(-1));
    // Alone it would be rounded without a word.
    fails(Effect.NONE, () -> shapes.sameSigned(1L << 53));
    fails(Effect.UNCERTAIN, () -> search.powerOfTwo(60));
    same(1L << 52, search.powerOfTwo(52));
    same(true, shapes.sameTruth(true));
    same(false, shapes.sameTruth(false));
    same(4, shapes.addOrOne(1, 3));
    same(2, shapes.addOrOne(1, null));
    same(Outcome.ok(3L), shapes.addExactly(1, 2));
    List<Long> widest = list(Long.MIN_VALUE, 0L, Long.MAX_VALUE);
    same(widest, shapes.largeNumbers(widest));
    BigInteger most = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    same(most, shapes.sameId(most));
    fails(Effect.NONE, () -> shapes.sameId(most.add(BigInteger.ONE)));
    BigInteger least = BigInteger.ONE.shiftLeft(127).negate();
    Account account = new Account(most, list(least, BigInteger.TEN), null, 7);
    same(
        Outcome.ok(new Account(most, list(least.add(BigInteger.ONE), BigInteger.valueOf(11)), null, 7)),
        shapes.pay(account, BigInteger.ONE));
    same(Outcome.error(least), shapes.pay(account, BigInteger.valueOf(-1)));
    double[] odd = {Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, -0.0, 0.1};
    for (int which = 0; which < odd.length; which++) same(odd[which], shapes.oddNumber(which));
    // The first answer decides how the next one crosses, and JavaScript gets a long one as columns.
    for (int count : new int[] {1, 5, 200, 200, 200}) {
      List<Reading> expected = new ArrayList<Reading>();
      for (int which = 0; which < count; which++) {
        double exact = odd[which % 5];
        Double maybe = which % 2 == 0 ? exact : null;
        expected.add(new Reading(exact, (float) exact, maybe, new Tuples.Two<Double, Integer>(exact, 1)));
      }
      same(expected, shapes.readings(count));
    }
  }

  static void texts() throws Throwable {
    Random random = new Random(2);
    List<Object> all = new ArrayList<Object>(list("", "\0", "\"\\/\b\f\n\r\t\u001f\u007f", "é\u2028\ufeff😀", "?"));
    while (all.size() < 500) {
      StringBuilder text = new StringBuilder();
      for (int left = random.nextInt(8); left > 0; left--) {
        int point = random.nextInt(random.nextBoolean() ? 256 : 0x110000);
        if (point < 0xd800 || point > 0xdfff) text.appendCodePoint(point);
      }
      all.add(text.toString());
    }
    same(all, shapes.sameJson(all));
    for (Object text : all) {
      String given = (String) text;
      same(new StringBuilder(given).reverse().toString(), search.reverse(given));
    }
    // Half a character is no text. Java itself would send a question mark.
    for (String half : list("\ud800", "a\udc00", "\ud800\ud800")) {
      fails(Effect.NONE, () -> search.reverse(half));
      fails(Effect.NONE, () -> shapes.sameJson(half));
      fails(Effect.NONE, () -> shapes.sameMap(Collections.singletonMap(half, 1L)));
    }
    char[] many = new char[300_000];
    Arrays.fill(many, 'ü');
    same(new String(many), search.reverse(new String(many)));
    same("A", shapes.upper("a"));
    fails(Effect.NONE, () -> shapes.upper("ab"));
    same("a" + java.io.File.separator + "b", shapes.joinPath("a", "b"));
    same("a, b", shapes.join(list("a", "b"), ", "));
  }

  static void arrays() throws Throwable {
    same(new byte[] {(byte) 254, 1}, search.mask(255, new byte[] {1, (byte) 254}));
    same(new byte[0], search.mask(1, new byte[0]));
    same(new double[] {2, Double.NaN, -0.0}, search.scale(new double[] {1, Double.NaN, -0.0}, 2));
    same(11.0, search.dot(new double[] {1, 2}, new double[] {3, 4}));
    // Rust answers -1 for a number an i32 cannot hold, and adds one to each.
    same(new int[] {-32767, 1, 2, 0}, search.shift(new short[] {-32768, 0}, 1, new long[] {1, 0xffffffffL}));
    fails(Effect.NONE, () -> search.shift(new short[0], 1, new long[] {1L << 32}));
    same(new short[] {-128, 127, 300}, shapes.smallNumbers(new byte[] {-128, 127}, new int[] {300}));
    fails(Effect.NONE, () -> shapes.smallNumbers(new byte[0], new int[] {-1}));
    same(new float[] {0.5f, 2.5f}, search.runningTotal(new float[] {0.5f, 2}).join());
    byte[] large = new byte[3_000_000];
    new Random(3).nextBytes(large);
    long sum = 0;
    for (byte one : large) sum += one & 255;
    same(sum, search.checksum(large));
    byte[] masked = search.mask(255, large);
    for (int at = 0; at < large.length; at++) if (masked[at] != ~large[at]) throw new AssertionError("byte " + at);
    fails(Effect.NONE, () -> search.checksum(null));
  }

  static void json() throws Throwable {
    Object deep = record("a", list(1L, "b", null, true, record("c", 0.5)), "", record(), "b", list());
    BigInteger large = BigInteger.ONE.shiftLeft(63);
    for (Object value : list(deep, null, false, 0L, -1L, Long.MIN_VALUE, large, 1.5, 1e300, "", list(list()), list(deep, deep))) {
      same(value, shapes.sameJson(value));
      same(value, shapes.sameBeside(value, new byte[] {1}));
      same(value, shapes.sameLater(value).join());
      same(Outcome.ok(value), shapes.askJson(() -> value));
      same(Outcome.ok(value), shapes.askJsonLater(() -> value).join());
    }
    for (Object wrong : list(Double.NaN, new Object(), list(Float.POSITIVE_INFINITY), new int[] {1}, Collections.singletonMap(1, 1)))
      fails(Effect.NONE, () -> shapes.sameJson(wrong));
    // Rust draws values of any form. Raw JSON has to say the same as the values it was printed from.
    for (int seed = 0; seed < 150; seed++) {
      List<Object> given = search.listAnything(seed, 60);
      Object text = shapes.sendJson(search.listAnythingJson(seed, 60)).join();
      for (int at = 0; at < 60; at++)
        if (!equal(((List<?>) text).get(at), given.get(at)))
          throw new AssertionError("seed " + seed + "\n" + given.get(at) + "\n" + ((List<?>) text).get(at));
    }
    // JavaScript stores half a letter as an escape, and a number no other side can hold.
    same(list("\ufffd", "😀\n", Double.POSITIVE_INFINITY), shapes.sendJson("[\"\\ud800\", \"\\ud83d\\ude00\\n\", 1e999]").join());
    Object nested = null;
    for (int depth = 0; depth < 100; depth++) nested = Collections.singletonMap("a", nested);
    same(nested, shapes.deepJson(100));
    // Rust would end the whole program where its stack ends.
    fails(Effect.UNCERTAIN, () -> shapes.nested(1_000_000));
    fails(Effect.UNCERTAIN, () -> shapes.nestedLater(1_000_000).join());
  }

  /** JSON has null for a number it has no word for, and one form for 1 and 1.0. */
  private static boolean equal(Object json, Object value) {
    if (value instanceof Double && (((Double) value).isNaN() || ((Double) value).isInfinite())) return json == null;
    if (json instanceof Number && value instanceof Number)
      return ((Number) json).doubleValue() == ((Number) value).doubleValue();
    if (json instanceof List && value instanceof List) {
      List<?> a = (List<?>) json, b = (List<?>) value;
      if (a.size() != b.size()) return false;
      for (int at = 0; at < a.size(); at++) if (!equal(a.get(at), b.get(at))) return false;
      return true;
    }
    if (json instanceof Map && value instanceof Map) {
      Map<?, ?> a = (Map<?, ?>) json, b = (Map<?, ?>) value;
      if (!a.keySet().equals(b.keySet())) return false;
      for (Object key : a.keySet()) if (!equal(a.get(key), b.get(key))) return false;
      return true;
    }
    return json == null ? value == null : json.equals(value);
  }

  static void forms() throws Throwable {
    EveryForm every = new EveryForm(library);
    Forms all = every.allForms();
    require(every.isAllForms(all), "a form changed on its way: " + all);
    require(every.areAllForms(list(all, all)).join(), "a form changed in a list");
    same(all, every.allForms());
    same(all.hashCode(), every.allForms().hashCode());
    same(Weight.HEAVY, all.weights.get(1));
    same(null, all.tags);
    same(new Corner(2.0, 3.0), all.ticked.get(0).corner);
    same(record("list", list(1L, null, record("a", "b")), "text", "more"), all.ticked.get(0).more);
    same(new Outline.Other("else"), all.outlines.get(4));
    StrangeNames strange = new StrangeNames(library);
    Any_ given =
        new Any_() {
          public List_ return_(List_ value) {
            return value;
          }

          public int wait_() {
            return 0;
          }
        };
    for (List_ value : all.strange) same(Outcome.ok(value), strange.delete(given, value));
    WideForms wide = new WideForms(library);
    require(wide.isWidest(wide.widest()), "a wide number changed");
    same(BigInteger.ONE.shiftLeft(128).subtract(BigInteger.ONE), wide.widest().larger.get(1));
    same(Outcome.ok(4950L), wide.ring(turn -> turn, 100).join());
    Outcome<Long, String> silent = wide.ring(turn -> {
      throw new IllegalStateException("no bell");
    }, 1).join();
    says("no bell", new Exception(silent.error));
    try (Toy toy = every.toy("name")) {
      same("name", toy.toString_());
      same(5, toy.getClass_(one -> one + 1, () -> 3));
    }
    for (Occasion occasion :
        list(Occasion.HELLO, new Occasion.Greeting("a"), new Occasion.Optional(null), new Occasion.Birthday("b", 3)))
      same(occasion, shapes.sameOccasion(occasion));
    List<Place> places = list(Place.NOWHERE, new Place.Point(1, 2));
    same(places, shapes.samePlaces(places));
    List<Area> areas = list(new Area.Round(0.5), new Area.Round(2.0), new Area.Flat(1, 255), new Area.Round(1.0));
    same(areas, shapes.sameAreas(areas));
    same(areas.subList(0, 2), shapes.sameAreas(areas.subList(0, 2)));
    List<TextOrNumber> mixed =
        list(
            new TextOrNumber.Number(1),
            new TextOrNumber.Text("1"),
            new TextOrNumber.Truth(true),
            new TextOrNumber.Inside(new TextOrNumber.Number(2)));
    same(mixed, shapes.sameMixed(mixed));
    same("A", shapes.which(new ByField.First(1)));
    same("B", shapes.which(new ByField.Second(1)));
    same(6L, shapes.nextStep(2));
    fails(Effect.NONE, () -> shapes.nextStep(3));
    same(new OddNames(true, "\0", 2), shapes.sameOddNames(new OddNamesInput(true, "\0", null)));
    same(
        new Labelled("ab", 3, new Merge(true)),
        shapes.mergeLabelled(new Labelled("a", 1, null), new Labelled("b", 2, new Merge(true))));
    same(4L, shapes.addTuple(new Tuples.Three<Long, String, Integer>(1L, "x", 3)));
    Tuples.Two<Float, Float> zero = new Tuples.Two<Float, Float>(0f, 0f);
    same(null, shapes.gradient(new Line(zero, zero)));
    same(2f, shapes.gradient(new Line(zero, new Tuples.Two<Float, Float>(1f, 2f))));
    same(6L, shapes.total(new Sum.Add(list(new Sum.Value(1), new Sum.Add(list(new Sum.Value(5)))))));
    same(Collections.singletonMap(-1, true), shapes.numberKeys(Collections.singletonMap(-1, true)));
    same(list("a", "b"), shapes.sameSet(list("b", "a", "b")));
    same(1L, shapes.halfEmpty(list(1.0, null)));
    same(0L, shapes.halfEmpty(null));
    same(new Nothing(), shapes.sameNothing(new Nothing()));
    same(list(list(list(1L)), list(list(1L))), shapes.nestedNumbers());
    same(null, search.lastWord(Collections.<String>emptyList(), null));
    fails(Effect.NONE, () -> search.lastWord(null, null));
    fails(Effect.NONE, () -> shapes.sameOccasion(null));
    same(
        Outcome.ok(new Page(list("ab", "b"), new Query("b", null))),
        search.findLines(new QueryInput("b", null), "ab\nc\nb"));
    same(Outcome.error(SearchError.EMPTY_QUERY), search.findLines(new QueryInput("", null), ""));
    same(Outcome.error(new SearchError.TooMany(1000)), search.findLines(new QueryInput("b", 1000L), ""));
    same("inner", shapes.refuse().error.cause.code);
    same("[1] b 2 None [3] 0.5 true", search.request(new byte[] {1}, "b", 2, null, new long[] {3}, 0.5, true));
  }

  static void rows() throws Throwable {
    RowChange[] changes = {null, RowChange.NO_NOTE, RowChange.RATIO, RowChange.NESTED, RowChange.NOT_FINITE};
    for (RowChange change : changes)
      for (int count : new int[] {1, 3, 300, 300}) {
        List<Row> rows = search.listRows(count, change);
        same(count, rows.size());
        for (int id = 0; id < count; id++) {
          boolean last = id == count - 1;
          Row expected =
              new Row(
                  id,
                  "\ufeffnäme \"" + id + "\" 😀",
                  last && change == RowChange.NOT_FINITE ? Double.NaN : id / 3.0 - 1,
                  id % 2 == 0,
                  id % 5 == 0 ? Level.VERY_HIGH : Level.LOW,
                  id < 3 ? null : 3 - id,
                  last && change == RowChange.NO_NOTE ? null : "nöte " + id,
                  null,
                  last && change == RowChange.NESTED ? list(1, 2) : null,
                  last && change == RowChange.RATIO ? 0.1f : null);
          same(expected, rows.get(id));
        }
      }
    for (int count : new int[] {2, 200, 200}) {
      List<Group> groups = search.listGroups(count);
      for (int id = 0; id < count; id++) {
        List<Member> members = new ArrayList<Member>();
        for (int n = 0; n < id % 4; n++) {
          List<String> tags = new ArrayList<String>();
          for (int tag = 0; tag < n; tag++) tags.add("😀" + tag);
          Spot spot = n == 1 ? null : new Spot(id / 4.0, true);
          members.add(new Member(tags, spot, n == 2 ? new Spot(id / 4.0, false) : null));
        }
        same(new Group("gröup " + id, members, list((double) id, -0.0)), groups.get(id));
      }
    }
    for (int count : new int[] {0, 1, 300, 20_000}) {
      List<Sample> samples = shapes.samples((long) count);
      same(count, samples.size());
      for (int id = 0; id < count; id++)
        same(new Sample((long) id << 20, (byte) -1, 0xffffffffL - id, id / 3.0, 0.1f, id % 2 == 0), samples.get(id));
      same(samples, shapes.sameSamples(samples));
    }
    Sample outside = new Sample(0L, (byte) 0, 1L << 32, 0.0, 0f, true);
    fails(Effect.NONE, () -> shapes.sameSamples(list(outside)));
    same(1, shapes.samples(1L).size());
    int links = 0;
    for (Link link = search.chain(100); link != null; link = link.next) links++;
    same(100, links);
    same(null, search.readPage(0));
    same(250, search.readPage(250).rows.size());
    same(new Spot(1.5, true), search.storedSpots(3).get(2));
    same(400, search.listRowsLater(400).join().size());
    List<String> words = search.listWords(400).orThrow();
    same(null, words.get(399));
    same("wörd😀398", words.get(398));
  }

  // Objects.

  static void objects() throws Throwable {
    long before = search.openDocuments();
    Document document = search.openDocument("a\nb").orThrow();
    same(2L, search.lineCount(document, null));
    same(4L, search.lineCount(document, document));
    same(5L, document.append(new byte[3]));
    same("a", document.nextLine().join());
    same("b", document.nextLine().join());
    same(null, document.nextLine().join());
    Cut cut = documents.cutDocument(document, true);
    same(2L, documents.readTicket(cut.ticket));
    same(before + 3, search.openDocuments());
    Document joined = documents.joinDocuments(cut.parts, document, cut.ticket).join().orThrow();
    same(4L, search.lineCount(joined, null));
    same(
        Outcome.error(list(new byte[] {'a'})),
        documents.joinDocuments(cut.parts.subList(0, 1), null, cut.ticket).join());
    // Its count does not fit, so nobody ever sees the parts it brought.
    fails(Effect.UNCERTAIN, () -> documents.cutDocument(document, false));
    same(before + 4, search.openDocuments());
    document.close();
    document.close();
    says("closed", fails(Effect.NONE, () -> search.lineCount(document, null)));
    says("closed", fails(Effect.NONE, () -> document.nextLine().join()));
    for (Document part : cut.parts) part.close();
    joined.close();
    cut.ticket.close();
    same(before, search.openDocuments());

    try (Library other = open();
        Document foreign = new TextSearch(other).openDocument("x").orThrow()) {
      says("another opened library", fails(Effect.NONE, () -> search.lineCount(foreign, null)));
    }
    same(before, search.openDocuments());

    File file = new File("a", new byte[] {1, (byte) 255}, list(new byte[] {2}), search.openDocument("in a file").orThrow());
    List<File> changed = documents.changeFiles(list(file, new File("b", new byte[0], null, null)), new byte[] {1});
    same(new byte[] {2, 0}, changed.get(0).data);
    same(list(new byte[] {3}), changed.get(0).more);
    same(null, changed.get(1).left);
    changed.get(0).left.close();
    file.left.close();
    same(before, search.openDocuments());
    List<Name> names = list(new Name.Text("a"), new Name.Bytes(new byte[] {1, 2}));
    same(names, documents.sameNames(names));
    same(null, documents.firstBytes(Collections.<byte[]>emptyList()));
    same(new byte[0], documents.firstBytes(list(new byte[0], new byte[] {1})));

    same(null, shapes.hatchMaybe(null));
    Bird bird = shapes.hatchMaybe("wren");
    bird.rename("lark");
    same("lark junior", bird.child().name());
    same("lark", bird.nameLater().join());
    shapes.setFavourite(bird);
    Bird again = shapes.favourite();
    require(shapes.sameBird(bird, again), "another bird came back");
    bird.close();
    same("lark", again.name());
    shapes.setFavourite(null);
    same(null, shapes.favourite());
    Outcome<Bird, Bird> nameless = shapes.hatchNamed("");
    require(!nameless.ok, "an error looks like an answer");
    same("", nameless.error.name());
    same("late", shapes.hatchLater("late").join().name());
    Aviary aviary = shapes.buildAviary();
    same("Carolyn", aviary.bird.name());
    same(null, aviary.spare);
    same("lark", shapes.visit(new VisitInput(aviary.bird, list(again))).name());
    same("Carolyn", shapes.visit(new VisitInput(aviary.bird, null)).name());
    require(shapes.sameBird(shapes.nationalBird(), shapes.nationalBird()), "two national birds");
    Repository repository = shapes.openRepository("/r");
    Remote remote = shapes.openRemote(repository, "origin");
    same(list("origin"), repository.remotes());
    remote.close();
    same(list(), repository.remotes());
    Remote kept = shapes.openRemote(repository, "fork");
    repository.close();
    same("/r/fork", kept.address());
    Tally tally = shapes.tally(-3);
    same(-3L, tally.total());
    same(Outcome.ok(-7L), tally.subtract(4, false));
    same(Outcome.error("nothing to subtract"), tally.subtract(0, true));
    same(true, tally.isAbove(-7.5).join());
  }

  /** System.gc() does nothing on Android 6 until somebody calls runFinalization(). */
  static void collect() {
    Runtime.getRuntime().gc();
  }

  /** Nobody closes these. The collector finds them. */
  static void forgotten() throws Exception {
    long before = search.openDocuments();
    forget();
    until(
        "the collector released everything",
        () -> {
          collect();
          return search.openDocuments() <= before && search.counted().get(1) == 0;
        });
  }

  /** Apart, because Android can take a finished variable of a running method for one in use. */
  private static void forget() {
    for (int count = 0; count < 200; count++) search.openDocument("forgotten").orThrow();
    search.countUp(1_000_000).orThrow().read().join();
  }

  /** Rust uses a class it was never handed, on this thread and on its own. */
  static void classes() throws Throwable {
    ClassUsers users = new ClassUsers(library);
    if (route == Route.JNA && "Dalvik".equals(System.getProperty("java.vm.name"))) {
      // Android shows its machine and the loader of the app through JNI alone.
      require(String.valueOf(users.greet("Al")).contains("has not met Java"), "Rust met Java through JNA");
      return;
    }
    for (int count = 0; count < 3; count++) {
      same(Outcome.ok("Hello Al"), users.greetLater("Al").join());
      same(Outcome.ok("Hello wörd"), users.greet("wörd"));
      Outcome<String, String> refused = users.greet("");
      require(!refused.ok && refused.error.contains("nobody is here"), "Rust did not hear what Java threw");
    }
  }

  // Later answers.

  static void later() throws Throwable {
    Later<Object> answer = shapes.sameLater("a");
    same("a", answer.get());
    require(answer.isDone() && !answer.isCancelled(), "an answered call looks open");
    same(false, answer.cancel(true));
    CountDownLatch heard = new CountDownLatch(2);
    shapes.sameLater("b").whenDone((value, failure) -> {
      if ("b".equals(value) && failure == null) heard.countDown();
    });
    answer.whenDone((value, failure) -> heard.countDown());
    until("somebody told the listeners", heard);
    // A thread of Rust can tell them. Whatever a program looks up by name depends on this loader.
    Thread here = Thread.currentThread();
    ClassLoader own = here.getContextClassLoader();
    here.setContextClassLoader(new ClassLoader(own) {});
    try (Library other = open()) {
      Shapes away = new Shapes(other);
      for (int count = 0; count < 20; count++) {
        AtomicReference<Object> loader = new AtomicReference<Object>();
        // Long enough for the thread that waits to fall asleep.
        Thread.sleep(2);
        away.sameLater("c").onAnswer((value, failure) -> loader.set(Thread.currentThread().getContextClassLoader()));
        until("somebody told the listener", () -> loader.get() != null);
        same(here.getContextClassLoader(), loader.get());
      }
    } finally {
      here.setContextClassLoader(own);
    }

    says("stopped on purpose", fails(Effect.UNCERTAIN, () -> search.stopAfterStart().join()));
    try {
      search.stopAfterStart().get();
      throw new AssertionError("a panic became an answer");
    } catch (ExecutionException failure) {
      says("stopped on purpose", failure.getCause());
    }

    TokioTools tokio = new TokioTools(library);
    same(42L, tokio.double_(21).join());
    Later<Void> forever = tokio.waitForever();
    try {
      forever.get(20, TimeUnit.MILLISECONDS);
      throw new AssertionError("it cannot answer");
    } catch (TimeoutException expected) {
      same(false, forever.isDone());
    }
    // This executor starts calls in order, so the first one runs by the time a later one has answered.
    tokio.double_(1).join();
    require(forever.cancel(true), "nothing was cancelled");
    require(forever.isCancelled(), "a cancelled call looks open");
    require(fails(Effect.UNCERTAIN, forever::join) instanceof CallFailed.Cancelled, "not told of the cancellation");

    // This one cleans up first and then answers, although it was cancelled.
    Later<String> last = tokio.finishFirst("work");
    last.cancel(true);
    try {
      same("work finished", last.join());
    } catch (CallFailed.Cancelled before) {
      same(Effect.NONE, before.effect);
    }

    // Interrupting the thread that waits stops the call.
    AtomicReference<Throwable> seen = new AtomicReference<Throwable>();
    Thread waiting = new Thread(() -> {
      try {
        tokio.waitForever().join();
      } catch (Throwable failure) {
        seen.set(failure);
      }
    });
    waiting.start();
    waiting.interrupt();
    until("an interrupted thread stopped waiting", () -> !waiting.isAlive());
    require(seen.get() instanceof CallFailed, "an interrupted thread got an answer");
    try {
      Class.forName("java.util.concurrent.CompletableFuture");
    } catch (ClassNotFoundException android6) {
      return;
    }
    Futures.check(shapes, search);
  }

  /** Apart, because Android 6 cannot load it. */
  static final class Futures {
    static void check(Shapes shapes, TextSearch search) throws Exception {
      same(2, shapes.sameLater("ab").toCompletableFuture().thenApply(text -> ((String) text).length()).get());
      Object failed = search.stopAfterStart().toCompletableFuture().handle((value, failure) -> failure).get();
      require(failed instanceof CallFailed, "a future lost its failure");
    }
  }

  /** Two at a time. Whoever waits can leave, and the others keep their places. */
  static void places() throws Throwable {
    FewPlaces few = new FewPlaces(library);
    few.letGo(false);
    List<Later<Void>> blocked = new ArrayList<Later<Void>>();
    for (int count = 0; count < 4; count++) blocked.add(few.block());
    Later<Long> behind = few.insideLater();
    until("two calls run", () -> few.inside() == 2);
    Thread.sleep(20);
    same(2L, few.inside());
    same(false, behind.isDone());
    require(blocked.get(2).cancel(true), "a waiting call cannot leave");
    fails(Effect.NONE, blocked.get(2)::join);
    // The caller of a running one is free at once. Its place stays taken until its thread is.
    require(blocked.get(0).cancel(true), "a running call cannot be cancelled");
    fails(Effect.UNCERTAIN, blocked.get(0)::join);
    Thread.sleep(20);
    same(2L, few.inside());
    few.letGo(true);
    blocked.get(1).join();
    blocked.get(3).join();
    behind.join();
    until("all calls ended", () -> few.inside() == 0);
  }

  // Streams.

  static void streams() throws Throwable {
    long next = 0;
    for (long number : search.countUp(500).orThrow()) same(next++, number);
    same(500L, next);
    until("the stream ended", () -> search.counted().get(1) == 0);
    same(Outcome.error("nothing to count"), search.countUp(0));
    RustStream<Long> left = search.countUp(999).orThrow();
    same(0L, left.iterator().next());
    left.close();
    until("the stream was left", () -> search.counted().get(1) == 0);
    same(list(), left.read().join());

    RustStream<Long> breaks = search.countUp(2000).orThrow();
    says("stopped on purpose", fails(Effect.UNCERTAIN, () -> {
      for (long number : breaks) require(number < 1000, "it went on after a panic");
    }));
    until("the broken stream ended", () -> search.counted().get(1) == 0);

    List<Row> rows = new ArrayList<Row>();
    for (Row row : search.streamRows(300).join()) rows.add(row);
    same(search.listRows(300, null), rows);
    int chunk = 0;
    for (byte[] bytes : search.readChunks(5)) {
      byte[] expected = new byte[chunk == 2 ? 0 : 20_000];
      Arrays.fill(expected, (byte) chunk++);
      same(expected, bytes);
    }
    same(5, chunk);
    int files = 0;
    for (File one : documents.streamFiles(4)) {
      same(String.valueOf(files), one.name);
      same(files++, one.data.length);
      one.left.close();
    }
    same(4, files);
    List<Outcome<byte[], String>> chunks = new ArrayList<Outcome<byte[], String>>();
    for (Outcome<byte[], String> one : shapes.failingChunks()) chunks.add(one);
    same(list(Outcome.ok("partial".getBytes("UTF-8")), Outcome.error("boom")), chunks);

    // A reader that waits hears of the end when another thread closes the stream.
    SilentRead silent = search.observeRead();
    RustStream<Long> quiet = search.staySilent(silent);
    Later<List<Long>> waiting = quiet.read();
    silent.polled().join();
    quiet.close();
    same(list(), waiting.join());
    silent.released().join();
    silent.close();

    EagerSource eager = new EagerSource(library);
    long made = eager.made().get(0);
    RustStream<Long> numbers = eager.makeNumbers(100_000, 10);
    same(0L, numbers.iterator().next());
    Thread.sleep(20);
    require(eager.made().get(0) - made < 20_000, "nothing holds back a fast source");
    numbers.close();
    until("the source stopped", () -> eager.made().get(1) == 0);
  }

  // Functions.

  static void functions() throws Throwable {
    Document document = search.openDocument("a\nbb\nc").orThrow();
    same(list("a", "c"), document.keepLines((line, index) -> index != 1));
    same("Hello Jo", shapes.introduce(() -> "Jo", name -> "Hello " + name));
    same("Some(3)", shapes.catch_((none, name) -> none == null ? name.length() - 2L : null));
    same("None", shapes.catch_((none, name) -> null));
    IllegalStateException mine = new IllegalStateException("mine");
    CallFailed told = fails(Effect.UNCERTAIN, () -> shapes.catch_((none, name) -> {
      throw mine;
    }));
    require(told.getCause() == mine, "the exception of the caller is gone");
    // An answer of the wrong kind never reaches Rust as another value.
    fails(Effect.UNCERTAIN, () -> shapes.askJson(() -> new Object()));
    // A call inside a function uses memory of its own.
    same(list("bb"), document.keepLines((line, index) -> search.reverse(line).length() == search.lineCount(document, null) - 1));
    BigInteger most = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    BigInteger answer = BigInteger.valueOf(-5);
    same(Outcome.ok(answer), shapes.askId(id -> id.equals(most) ? answer : id));

    same(Outcome.ok(12L), search.sumAnswers(new long[] {1, 2, 3}, number -> number * 2).join());
    Outcome<Long, String> refused = search.sumAnswers(new long[] {1}, number -> {
      throw mine;
    }).join();
    says("mine", new Exception(refused.error));
    same(Outcome.ok("Hello Al"), shapes.introduceLater(() -> "Al", name -> "Hello " + name).join());
    // Rust asks on threads of its own.
    same(Outcome.ok(56L), shapes.askFromThreads(8, number -> number * 2).join());
    AtomicInteger events = new AtomicInteger();
    same(Outcome.ok(4L), shapes.watch(10, event -> events.incrementAndGet() < 4).join());
    AtomicInteger chunks = new AtomicInteger();
    same(Outcome.ok(6L), shapes.takeBytes(100, () -> chunks.incrementAndGet() > 2 ? null : new byte[3]).join());

    Map<String, String> titles = new ConcurrentHashMap<String, String>();
    titles.put("1", "old");
    AtomicReference<Catalogue> outlived = new AtomicReference<Catalogue>();
    Outcome<Void, String> done = shapes.withCatalogue(
        titles::get,
        titles::put,
        catalogue -> {
          same(Outcome.ok("old"), catalogue.rename("1", "new").join());
          same(Outcome.ok(null), catalogue.rename("2", "other").join());
          outlived.set(catalogue);
        }).join();
    same(Outcome.ok(null), done);
    same("new", titles.get("1"));
    // Its functions went with the call that lent them.
    require(!outlived.get().rename("1", "late").join().ok, "Rust still reaches a function that was taken back");
    same("new", titles.get("1"));

    File file = new File("a", new byte[] {1}, null, null);
    File back = documents.trade(file, (given, gift) -> {
      same(file, given);
      same(1L, search.lineCount(gift, null));
      return new File("back", given.data, null, gift);
    }).join().orThrow();
    same("back", back.name);
    same(1L, search.lineCount(back.left, null));

    // Cancelling asks it to stop, and it still hands over what it has.
    CountDownLatch started = new CountDownLatch(1);
    Later<Outcome<Document, String>> stopping = search.readUntilStopped("a\nb", one -> started.countDown());
    until("it started", started);
    require(stopping.cancel(true), "nothing to cancel");
    same(2L, search.lineCount(stopping.join().orThrow(), null));
  }

  // Failures.

  /** Even its message fails. */
  static final class Unprintable extends Error {
    private static final long serialVersionUID = 1;

    @Override
    public String toString() {
      throw new StackOverflowError();
    }
  }

  /** Whoever forgets that Java has more than exceptions leaves somebody waiting for good. */
  static <T> T soon(Future<T> answer) throws Exception {
    until("a call ended", answer::isDone);
    return answer.get();
  }

  static void errors() throws Throwable {
    List<Object> endless = new ArrayList<Object>();
    endless.add(endless);
    long before = search.openDocuments();
    Library own = open();
    Shapes mine = new Shapes(own);
    new TextSearch(own).openDocument("a").orThrow();
    fails(Effect.NONE, () -> mine.sameJson(endless));
    fails(Effect.NONE, () -> mine.sameLater(endless).join());
    fails(Effect.UNCERTAIN, () -> mine.askJson(() -> endless));
    require(!soon(mine.askJsonLater(() -> endless)).ok, "an endless list became an answer");
    fails(Effect.UNCERTAIN, () -> mine.askJson(() -> {
      throw new Unprintable();
    }));
    require(!soon(mine.askJsonLater(() -> {
      throw new Unprintable();
    })).ok, "an error became an answer");

    // A listener that fails is the program's own affair. Every other call goes on.
    AtomicReference<Throwable> reported = new AtomicReference<Throwable>();
    Thread.UncaughtExceptionHandler usual = Thread.getDefaultUncaughtExceptionHandler();
    Thread.setDefaultUncaughtExceptionHandler((thread, failure) -> reported.set(failure));
    try {
      CountDownLatch listens = new CountDownLatch(1);
      Later<Outcome<Object, String>> answer = mine.askJsonLater(() -> {
        listens.await();
        return 1;
      });
      IllegalStateException careless = new IllegalStateException("careless");
      answer.onAnswer((value, failure) -> {
        throw careless;
      });
      CountDownLatch next = new CountDownLatch(1);
      answer.onAnswer((value, failure) -> next.countDown());
      listens.countDown();
      until("the next listener heard as well", next);
      require(reported.get() == careless, "nobody heard of the failed listener");
      same("a", soon(mine.sameLater("a")));
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(usual);
    }
    own.close();
    until("the library let go after errors", () -> search.openDocuments() <= before);

    // What Java throws when the machine gives it no more threads.
    try (Library crowded = open().on(work -> {
      throw new OutOfMemoryError("no more threads");
    })) {
      Shapes alone = new Shapes(crowded);
      says("no more threads", new Exception(soon(alone.askJsonLater(() -> 1)).error));
      String large = new String(new char[20_000]);
      same(large, soon(alone.sameLater(large)));
      CountDownLatch heard = new CountDownLatch(1);
      alone.sameLater(1).whenDone((value, failure) -> heard.countDown());
      until("a listener without a thread heard", heard);
    }

    char[] brackets = new char[200_000];
    Arrays.fill(brackets, 0, 100_000, '[');
    Arrays.fill(brackets, 100_000, 200_000, ']');
    Later<Object> deep = shapes.sendJson(new String(brackets));
    try {
      soon(deep);
      throw new AssertionError("an endlessly deep answer was read");
    } catch (ExecutionException failure) {
      same(Effect.UNCERTAIN, ((CallFailed) failure.getCause()).effect);
      Throwable cause = failure.getCause().getCause().getCause();
      if (!(cause instanceof StackOverflowError)) throw new AssertionError("another failure", failure);
    }
  }

  static void failures() throws Throwable {
    WordTools words = new WordTools(library);
    CallFailed panic = fails(Effect.UNCERTAIN, () -> words.countWords("stop"));
    says("stopped on purpose", panic);
    says("countWords", panic);
    same(2L, words.countWords("still here"));
    says("exponent exceeds u64", fails(Effect.UNCERTAIN, () -> search.powerOfTwo(64)));
    SecretTools secret = new SecretTools(library);
    same(Outcome.error("three"), secret.half(3));
    for (Job job : list((Job) () -> secret.half(1), () -> secret.halfLater(1).join()))
      require(!fails(Effect.UNCERTAIN, job).getMessage().contains("secret formula"), "a secret got out");
    // An answer that did not fit still belongs to the call that made it.
    for (int length : new int[] {1, 16_384, 16_385, 100_000}) same(length, search.countRuns(length).length());

    try (Library stale = open()) {
      says("other source", fails(Effect.NONE, () -> stale.service(Peek.stale(Tables.WORDS))));
      says("speaks protocol", fails(Effect.NONE, () -> stale.service(Peek.newer(Tables.WORDS))));
      CallFailed unknown = fails(Effect.NONE, () -> stale.service(Peek.unknown(Tables.WORDS)));
      require(unknown.getSuppressed().length == 1, "no reason why " + route + " failed");
      // One wrong service does not spoil the library for the others.
      same(1L, new WordTools(stale).countWords("one"));
    }
    try (Library absent = Library.at(file + ".absent").through(route)) {
      fails(Effect.NONE, () -> new WordTools(absent));
    }
  }

  static void closing() throws Throwable {
    // The collector may still take some of these away.
    long before = search.openDocuments();
    Library own = open();
    FewPlaces few = new FewPlaces(own);
    TextSearch texts = new TextSearch(own);
    few.letGo(false);
    Later<Void> running = few.block();
    until("it runs", () -> few.inside() == 1);
    Document document = texts.openDocument("a").orThrow();
    RustStream<Long> stream = texts.countUp(1000).orThrow();
    own.close();
    own.close();
    says("closed", fails(Effect.NONE, () -> texts.reverse("a")));
    says("closed", fails(Effect.NONE, () -> texts.listRowsLater(1).join()));
    says("closed", fails(Effect.NONE, () -> stream.read().join()));
    says("closed", fails(Effect.NONE, () -> new WordTools(own)));
    same(false, running.isDone());
    new FewPlaces(library).letGo(true);
    // Whoever was let in gets the answer. Only then does the library let go of everything.
    running.join();
    until("Rust dropped what the library kept", () -> search.counted().get(1) == 0 && search.openDocuments() <= before);
    document.close();

    // The thread that opened a library may end long before the library does.
    Library shared = open();
    AtomicReference<TextSearch> elsewhere = new AtomicReference<TextSearch>();
    Thread opener = new Thread(() -> elsewhere.set(new TextSearch(shared)));
    opener.start();
    opener.join();
    Document alive = elsewhere.get().openDocument("a\nb").orThrow();
    same(2L, elsewhere.get().lineCount(alive, null));
    same(list("b"), alive.keepLines((line, index) -> index == 1));
    same(3, elsewhere.get().listRowsLater(3).join().size());
    shared.close();
    require(search.openDocuments() <= before, "a closed library kept a document");
  }

  // Threads.

  interface Start {
    Thread start(Runnable work) throws Exception;
  }

  static void threads() throws Throwable {
    crowd(16, 100, work -> {
      Thread thread = new Thread(work);
      thread.start();
      return thread;
    });
    Object builder;
    try {
      // Java 21. A virtual thread can wake up on another native one.
      builder = Thread.class.getMethod("ofVirtual").invoke(null);
    } catch (NoSuchMethodException older) {
      return;
    }
    java.lang.reflect.Method start = Class.forName("java.lang.Thread$Builder").getMethod("start", Runnable.class);
    try {
      ((Thread) start.invoke(builder, (Runnable) () -> {})).join();
    } catch (java.lang.reflect.InvocationTargetException broken) {
      // A program started from a shell of Android 17 cannot even start an empty one.
      System.out.println("Not run: virtual threads, " + broken.getCause());
      return;
    }
    crowd(300, 5, work -> (Thread) start.invoke(builder, work));
  }

  private static void crowd(int count, int rounds, Start start) throws Throwable {
    AtomicReference<Throwable> broken = new AtomicReference<Throwable>();
    List<Thread> threads = new ArrayList<Thread>();
    for (int number = 0; number < count; number++) {
      long own = number;
      threads.add(start.start(() -> {
        try (Document document = search.openDocument(own + "\nlast").orThrow()) {
          for (int round = 0; round < rounds && broken.get() == null; round++) {
            String text = own + ":" + round;
            same(new StringBuilder(text).reverse().toString(), search.reverse(text));
            // Too long for one reply, so it needs a second call.
            same(20_000L + own, (long) search.countRuns(20_000 + own).length());
            same(list("last"), document.keepLines((line, index) -> index == 1));
            same(text, shapes.sameLater(text).join());
            same(Outcome.ok(3 * own), search.sumAnswers(new long[] {own, own, own}, one -> one).join());
            shapes.hatch(text).close();
          }
        } catch (Throwable failure) {
          broken.compareAndSet(null, failure);
        }
      }));
    }
    for (Thread thread : threads) thread.join();
    if (broken.get() != null) throw broken.get();
  }

  public static void main(String[] arguments) throws Throwable {
    file = arguments[0];
    route = Route.valueOf(arguments[1]);
    Map<String, Job> jobs = new LinkedHashMap<String, Job>();
    jobs.put("numbers", Client::numbers);
    jobs.put("texts", Client::texts);
    jobs.put("arrays", Client::arrays);
    jobs.put("json", Client::json);
    jobs.put("forms", Client::forms);
    jobs.put("rows", Client::rows);
    jobs.put("objects", Client::objects);
    jobs.put("forgotten", Client::forgotten);
    jobs.put("later", Client::later);
    jobs.put("places", Client::places);
    jobs.put("streams", Client::streams);
    jobs.put("functions", Client::functions);
    jobs.put("kept", Kept::check);
    jobs.put("classes", Client::classes);
    jobs.put("errors", Client::errors);
    jobs.put("failures", Client::failures);
    jobs.put("closing", Client::closing);
    jobs.put("threads", Client::threads);
    jobs.put("endings", () -> Endings.check(library, 40));
    library = open();
    shapes = new Shapes(library);
    search = new TextSearch(library);
    documents = new DocumentTools(library);
    StringBuilder times = new StringBuilder();
    int broken = 0;
    for (Map.Entry<String, Job> job : jobs.entrySet()) {
      if (arguments.length > 2 && !arguments[2].equals(job.getKey())) continue;
      long start = System.nanoTime();
      try {
        job.getValue().run();
        times.append(' ').append(job.getKey()).append(' ').append((System.nanoTime() - start) / 1_000_000);
      } catch (Throwable failure) {
        broken++;
        System.out.println("BROKEN " + job.getKey());
        failure.printStackTrace(System.out);
      }
    }
    library.close();
    System.out.println((broken == 0 ? "PASSED " : "FAILED ") + route + ", ms:" + times);
    // The threads of the library let the program end. A shell of Android keeps it alive.
    if (broken != 0 || "Dalvik".equals(System.getProperty("java.vm.name"))) System.exit(broken);
  }
}
