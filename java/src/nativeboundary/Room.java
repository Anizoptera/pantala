package nativeboundary;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.atomic.AtomicReferenceArray;

/**
 * The native memory of one call: its request and its reply. A call borrows one, and a call inside a
 * callback borrows another. They are not tied to threads, because a program can have a million
 * virtual ones. A call that ran out of stack or memory gives its room back as well, so memory and its
 * address are stored together, once both are there.
 */
final class Room {
  /** Ordinary requests and replies fit without a second call. */
  private static final int SIZE = 16_384;
  /** One large call must not keep its memory for good. */
  static final int KEPT = 1 << 20;
  /** Threads that call at once rarely want the same place. */
  private static final int PLACES = 64;
  private static final int NEAR = 4;
  private static final AtomicReferenceArray<Room> IDLE = new AtomicReferenceArray<Room>(PLACES);

  final Carrier carrier;
  final ValueWriter writer = new ValueWriter();
  ByteBuffer request;
  long requestAddress;
  ByteBuffer reply;
  long replyAddress;
  int capacity;
  /** How much of it the last call wrote. */
  int length;
  /** Where its call counts as running, or -1. */
  int place = -1;
  /** The next one that {@link Library#untidy} waits for. */
  Room next;
  /** The last reply, copied to where Java reads fastest. */
  byte[] bytes = new byte[256];

  private Room(Carrier carrier) {
    this.carrier = carrier;
    request(SIZE);
    reply(SIZE);
  }

  private static ByteBuffer memory(int size) {
    return ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder());
  }

  /** Make room for a request and start writing it. */
  ByteBuffer request(int size) {
    if (request == null || request.capacity() < size) {
      ByteBuffer larger = memory(size);
      requestAddress = carrier.address(larger);
      request = larger;
    }
    ((Buffer) request).clear();
    return request;
  }

  void reply(int size) {
    if (reply != null && capacity >= size) return;
    ByteBuffer larger = memory(size);
    replyAddress = carrier.address(larger);
    reply = larger;
    capacity = size;
  }

  /** Copy this much of the reply out of native memory. */
  byte[] read(int length) {
    if (bytes.length < length) bytes = new byte[Math.max(length, Math.min(2 * bytes.length, KEPT))];
    ((Buffer) reply).clear();
    reply.get(bytes, 0, length);
    return bytes;
  }

  static int place() {
    long id = Thread.currentThread().getId();
    return (int) (id * 0x9E3779B97F4A7C15L >>> 58);
  }

  static Room take(Carrier carrier) {
    int place = place();
    for (int step = 0; step < NEAR; step++) {
      int index = (place + step) % PLACES;
      Room room = IDLE.get(index);
      // Addresses mean the same to every carrier.
      if (room != null && IDLE.compareAndSet(index, room, null)) return room;
    }
    return new Room(carrier);
  }

  /** End a call. Where the stack ends in here, calling it again does what is left. */
  void settle(Library library) {
    writer.giveUses();
    if (place < 0) return;
    library.count(place, -1);
    place = -1;
  }

  void give() {
    writer.clear();
    if (capacity > KEPT || request.capacity() > KEPT || bytes.length > KEPT) return;
    int place = place();
    for (int step = 0; step < NEAR; step++)
      if (IDLE.compareAndSet((place + step) % PLACES, null, this)) return;
  }
}
