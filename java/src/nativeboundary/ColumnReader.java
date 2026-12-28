package nativeboundary;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Reads what calls/columns.rs wrote. A column holds one field of every record. Records are read in
 * order, so each column only remembers how far it was read.
 */
final class ColumnReader extends ValueReader {
  /** The first byte of columns. No JSON starts with it. */
  static final byte COLUMNS = 1;
  private static final int NUMBERS = 1;
  private static final int TRUTHS = 2;
  private static final int TEXTS = 3;
  private static final int RECORDS = 4;
  private static final int LISTS = 5;
  /** Why a row has no value. */
  private static final int NULL = 1;
  private static final int ABSENT = 2;

  private final byte[] reply;
  private int from;
  private final int end;
  private final Column root;
  /** The column of the next value. */
  private Column at;
  /** The lists and records around it. */
  private Frame[] around = new Frame[8];
  private int depth;

  private static final class Column {
    int kind;
    int filled;
    int rows;
    /** Where the gaps start. */
    int gaps;
    /** Where numbers, truths or lengths start. */
    int cells;
    String text;
    Names names;
    /** The fields of a record, or the elements of a list. */
    Column[] inside;
    /** How far it was read. */
    int row;
    int cell;
    int unit;
    /** Where the names a program asked for last stand among these. */
    Names asked;
    int[] places;
  }

  private static final class Frame {
    Column column;
    /** Elements still to come, or the next field. */
    int next;
  }

  ColumnReader(byte[] reply, int from, int end) {
    this.reply = reply;
    this.from = from + 8;
    this.end = end;
    root = column();
    at = root;
    if (this.from != end || Math.max(root.rows, root.filled) != 1) throw invalid();
  }

  private static Mismatch invalid() {
    return new Mismatch("the columns of the reply do not fit together");
  }

  /** Pass a part, which starts at a multiple of eight. */
  private int part(int count, int size) {
    int here = from;
    long next = here + ((long) count * size + 7 & -8);
    if (count < 0 || next > end) throw invalid();
    from = (int) next;
    return here;
  }

  private Column column() {
    Column column = new Column();
    int head = part(4, 4);
    column.kind = JsonReader.word(reply, head);
    column.filled = JsonReader.word(reply, head + 4);
    column.rows = JsonReader.word(reply, head + 8);
    int size = JsonReader.word(reply, head + 12);
    if (column.rows != 0) {
      column.gaps = part(column.rows, 1);
      int filled = 0;
      for (int row = 0; row < column.rows; row++) {
        int gap = reply[column.gaps + row];
        if (gap == 0) filled++;
        else if (gap != NULL && gap != ABSENT) throw invalid();
      }
      if (filled != column.filled) throw invalid();
    }
    switch (column.kind) {
      case 0:
        if (column.filled != 0) throw invalid();
        break;
      case NUMBERS:
        column.cells = part(column.filled, 8);
        break;
      case TRUTHS:
        column.cells = part(column.filled, 1);
        break;
      case TEXTS:
        column.cells = part(column.filled, 4);
        column.text = new String(reply, part(size, 1), size, Names.UTF_8);
        break;
      case RECORDS: {
        int start = part(size, 1);
        List<Object> names = new JsonReader(reply, start, start + size).anyList();
        column.names = new Names(names.toArray(new String[0]));
        column.inside = new Column[names.size()];
        for (int field = 0; field < column.inside.length; field++) {
          Column inside = column.inside[field] = column();
          if ((inside.rows == 0 ? inside.filled : inside.rows) != column.filled) throw invalid();
        }
        break;
      }
      case LISTS: {
        column.cells = part(column.filled, 4);
        column.inside = new Column[] {column()};
        break;
      }
      default:
        throw invalid();
    }
    return column;
  }

  private double cell(Column column, int cell) {
    int here = column.cells + 8 * cell;
    return Double.longBitsToDouble(
        JsonReader.word(reply, here) & 0xffffffffL | (long) JsonReader.word(reply, here + 4) << 32);
  }

  /** Take the next value of this kind. */
  private Column take(int kind, String expected) {
    Column column = at;
    if (column.kind != kind || gapOf(column) != 0) throw new Mismatch("expected " + expected);
    column.row++;
    return column;
  }

  @Override
  public boolean none() {
    if (gapOf(at) != NULL) return false;
    at.row++;
    return true;
  }

  private int gapOf(Column column) {
    return column.rows == 0 ? 0 : reply[column.gaps + column.row];
  }

  @Override
  public boolean truth() {
    Column column = take(TRUTHS, "true or false");
    return reply[column.cells + column.cell++] != 0;
  }

  @Override
  public long whole() {
    double value = number();
    long whole = (long) value;
    if (whole != value) throw new Mismatch("expected a whole number");
    return whole;
  }

  @Override
  public double number() {
    Column column = take(NUMBERS, "a number");
    return cell(column, column.cell++);
  }

  @Override
  public float shortNumber() {
    return (float) number();
  }

  @Override
  public String text() {
    Column column = take(TEXTS, "a text");
    String text = textAt(column);
    column.cell++;
    column.unit += text.length();
    return text;
  }

  private String textAt(Column column) {
    int length = JsonReader.word(reply, column.cells + 4 * column.cell);
    if (length < 0 || length > column.text.length() - column.unit) throw invalid();
    return column.text.substring(column.unit, column.unit + length);
  }

  @Override
  public boolean isText() {
    return at.kind == TEXTS;
  }

  private Frame enter(Column column) {
    if (depth == around.length) around = Arrays.copyOf(around, 2 * depth);
    Frame frame = around[depth];
    if (frame == null) frame = around[depth] = new Frame();
    depth++;
    frame.column = column;
    frame.next = 0;
    return frame;
  }

  @Override
  public void startList() {
    Column column = take(LISTS, "a list");
    enter(column).next = JsonReader.word(reply, column.cells + 4 * column.cell++);
  }

  @Override
  public boolean more() {
    Frame frame = around[depth - 1];
    if (frame.next-- == 0) {
      depth--;
      return false;
    }
    at = frame.column.inside[0];
    return true;
  }

  @Override
  public void startRecord() {
    Column column = take(RECORDS, "a record");
    column.cell++;
    enter(column);
  }

  /** The next field this record has, or -1. */
  private int nextField(Frame frame) {
    Column[] fields = frame.column.inside;
    while (frame.next < fields.length) {
      int index = frame.next++;
      Column field = fields[index];
      if (gapOf(field) != ABSENT) {
        at = field;
        return index;
      }
      field.row++;
    }
    depth--;
    return -1;
  }

  @Override
  public int field(Names names) {
    Column column = around[depth - 1].column;
    int index = nextField(around[depth - 1]);
    if (index < 0) return Names.END;
    if (column.asked != names) {
      int[] places = new int[column.inside.length];
      for (int field = 0; field < places.length; field++)
        places[field] = names.find(column.names.texts[field]);
      column.places = places;
      column.asked = names;
    }
    return column.places[index];
  }

  @Override
  public String field() {
    Column column = around[depth - 1].column;
    int index = nextField(around[depth - 1]);
    return index < 0 ? null : column.names.texts[index];
  }

  @Override
  public void skip() {
    any();
  }

  @Override
  public String peek(String field) {
    if (at.kind != RECORDS) throw new Mismatch("expected a record");
    int index = at.names.find(field);
    if (index < 0) return null;
    Column column = at.inside[index];
    return column.kind == TEXTS && gapOf(column) == 0 ? textAt(column) : null;
  }

  @Override
  public Object mark() {
    List<int[]> places = new ArrayList<int[]>();
    note(root, places);
    Frame[] frames = new Frame[depth];
    for (int index = 0; index < depth; index++) {
      frames[index] = new Frame();
      frames[index].column = around[index].column;
      frames[index].next = around[index].next;
    }
    return new Object[] {places, at, frames};
  }

  private static void note(Column column, List<int[]> places) {
    places.add(new int[] {column.row, column.cell, column.unit});
    if (column.inside != null) for (Column inside : column.inside) note(inside, places);
  }

  private static void restore(Column column, java.util.Iterator<int[]> places) {
    int[] place = places.next();
    column.row = place[0];
    column.cell = place[1];
    column.unit = place[2];
    if (column.inside != null) for (Column inside : column.inside) restore(inside, places);
  }

  @Override
  @SuppressWarnings("unchecked")
  public void reset(Object mark) {
    Object[] parts = (Object[]) mark;
    restore(root, ((List<int[]>) parts[0]).iterator());
    at = (Column) parts[1];
    Frame[] frames = (Frame[]) parts[2];
    depth = frames.length;
    for (int index = 0; index < depth; index++) {
      around[index].column = frames[index].column;
      around[index].next = frames[index].next;
    }
  }

  @Override
  public Object any() {
    if (none()) return null;
    switch (at.kind) {
      case NUMBERS: {
        double value = number();
        long whole = (long) value;
        return whole == value && (whole != 0 || 1 / value > 0) ? (Object) whole : (Object) value;
      }
      case TRUTHS: return truth();
      case TEXTS: return text();
      case RECORDS: return anyRecord();
      default: return anyList();
    }
  }

  @Override
  void finish() {
    if (depth != 0) throw new Mismatch("the value goes on");
  }
}
