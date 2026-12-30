package hosted;

import nativeboundary.Later;
import nativeboundary.Library;

/** The Java half of the example {@code java_program}: Rust starts it and calls what it leaves. */
public final class Program {
  private static final Library PROGRAM = Library.inProgram();
  private static Later<?> translating;

  public static void main(String[] arguments) throws Exception {
    switch (arguments[0]) {
      case "translate":
        translating = new PhraseBook(PROGRAM).translateWith(Program::translate);
        break;
      case "end":
        // It decides itself when it ends, and may call the function until then.
        translating.cancel(true);
        translating.get();
        break;
      case "busy":
        for (int each = 0; each < 4; each++) daemon(Program::startAndCollect);
        break;
      case "close":
        PROGRAM.close();
        break;
      default:
        throw new IllegalArgumentException("Nobody knows " + arguments[1]);
    }
  }

  private static Thread daemon(Runnable work) {
    Thread thread = new Thread(work);
    thread.setDaemon(true);
    thread.start();
    return thread;
  }

  private static void startAndCollect() {
    while (true) {
      daemon(() -> {});
      System.gc();
    }
  }

  private static String translate(String text, long times) {
    if (text.equals("refuse")) throw new IllegalStateException("There is no word for it.");
    if (text.equals("threads")) return Thread.getAllStackTraces().keySet().toString();
    StringBuilder all = new StringBuilder();
    for (long time = 0; time < times; time++) all.append(text.toUpperCase(java.util.Locale.ROOT));
    return all.toString();
  }
}
