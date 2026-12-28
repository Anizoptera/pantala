package nativeboundary;

/** The ways into a library, best first. */
public enum Route {
  /** Needs a library built with the feature {@code java}. */
  JNI,
  /** {@code java.lang.foreign}, from Java 22. Absent on Android. */
  FOREIGN,
  /** Needs JNA beside the program. About a hundred times slower for a small call. */
  JNA
}
