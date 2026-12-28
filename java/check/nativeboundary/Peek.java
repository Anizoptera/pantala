package nativeboundary;

/** What only the check may see. */
public final class Peek {
  private Peek() {}

  /** What this JSON says, by the reader of answers. */
  public static Object json(String text) {
    byte[] bytes = text.getBytes(Names.UTF_8);
    ValueReader reader = ValueReader.of(bytes, 0, bytes.length, null);
    Object value = reader.any();
    reader.finish();
    return value;
  }

  /** The same service, as a program built from other source knows it. */
  public static Service.Table stale(Service.Table table) {
    return new Service.Table(table.name, table.symbol, table.types + 1, table.limit, table.entry);
  }

  /** A service this library does not have. */
  public static Service.Table unknown(Service.Table table) {
    Carrier.Entry absent =
        new Carrier.Entry() {
          @Override
          public Carrier load(String file, String name) {
            throw new UnsatisfiedLinkError("no such methods");
          }
        };
    return new Service.Table(table.name, table.symbol + "0", table.types, table.limit, absent);
  }
}
