package nativeboundary;

/** What a failed call may have done. */
public enum Effect {
  /** Nothing ran. Calling again is safe. */
  NONE,
  /** The function may have run. Never repeat it blindly. */
  UNCERTAIN
}
