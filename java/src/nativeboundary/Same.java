package nativeboundary;

import java.lang.reflect.Array;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Equality and text of generated classes. Lists of numbers and bytes are arrays, which Java compares
 * by where they lie, also inside its lists and maps.
 */
public final class Same {
  private Same() {}

  public static boolean same(Object a, Object b) {
    if (a == b) return true;
    if (a == null || b == null) return false;
    if (a instanceof List && b instanceof List) {
      if (((List<?>) a).size() != ((List<?>) b).size()) return false;
      Iterator<?> others = ((List<?>) b).iterator();
      for (Object item : (List<?>) a) if (!same(item, others.next())) return false;
      return true;
    }
    if (a instanceof Map && b instanceof Map) {
      Map<?, ?> other = (Map<?, ?>) b;
      if (((Map<?, ?>) a).size() != other.size()) return false;
      for (Map.Entry<?, ?> entry : ((Map<?, ?>) a).entrySet())
        if (!other.containsKey(entry.getKey()) || !same(entry.getValue(), other.get(entry.getKey()))) return false;
      return true;
    }
    if (!a.getClass().isArray()) return a.equals(b);
    if (a.getClass() != b.getClass() || Array.getLength(a) != Array.getLength(b)) return false;
    for (int at = 0; at < Array.getLength(a); at++) if (!same(Array.get(a, at), Array.get(b, at))) return false;
    return true;
  }

  public static int hash(Object... fields) {
    int hash = 1;
    for (Object field : fields) hash = 31 * hash + hashOf(field);
    return hash;
  }

  private static int hashOf(Object value) {
    if (value == null) return 0;
    int hash = 1;
    if (value instanceof List) {
      for (Object item : (List<?>) value) hash = 31 * hash + hashOf(item);
    } else if (value instanceof Map) {
      for (Map.Entry<?, ?> entry : ((Map<?, ?>) value).entrySet()) hash += entry.getKey().hashCode() ^ hashOf(entry.getValue());
    } else if (value.getClass().isArray()) {
      for (int at = 0; at < Array.getLength(value); at++) hash = 31 * hash + Array.get(value, at).hashCode();
    } else return value.hashCode();
    return hash;
  }

  public static String text(Object value) {
    if (value instanceof List || value != null && value.getClass().isArray()) {
      StringBuilder all = new StringBuilder("[");
      Iterator<?> items = value instanceof List ? ((List<?>) value).iterator() : null;
      int length = items == null ? Array.getLength(value) : ((List<?>) value).size();
      for (int at = 0; at < length; at++)
        all.append(at == 0 ? "" : ", ").append(text(items == null ? Array.get(value, at) : items.next()));
      return all.append(']').toString();
    }
    if (!(value instanceof Map)) return String.valueOf(value);
    StringBuilder all = new StringBuilder("{");
    for (Map.Entry<?, ?> entry : ((Map<?, ?>) value).entrySet())
      all.append(all.length() == 1 ? "" : ", ").append(entry.getKey()).append('=').append(text(entry.getValue()));
    return all.append('}').toString();
  }
}
