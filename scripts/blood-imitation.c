// Stands in for a library built from scripts/crash.blood, so the check runs without a Blood
// compiler. It keeps the same promises: a crashed call returns zero and leaves a record on its
// thread, and the next normal return erases that record.
#include <stddef.h>
#include <stdint.h>

static _Thread_local int32_t code;
static _Thread_local const char *message = "";

int32_t blood_last_trap_code(void) { return code; }
const char *blood_last_trap_msg(void) { return message; }
int32_t blood_thread_enter(void) { return 0; }
void blood_thread_leave(void) {}

static int32_t crash(int32_t kind, const char *text) {
  code = kind;
  message = text;
  return 0;
}
static void done(void) { crash(0, ""); }

int32_t crash_divide(int32_t a, int32_t b) {
  if (b == 0) return crash(2, "trap: division_by_zero");
  done();
  return a / b;
}
double crash_half(double value) {
  done();
  return value / 2;
}
void crash_fill(uint8_t *out, size_t length, uint8_t value, uint64_t crash_at) {
  for (size_t i = 0; i < length; i++) {
    if (i == crash_at) {
      crash(9, "trap: assertion_failed");
      return;
    }
    out[i] = value;
  }
  done();
}
uint64_t crash_heap(uint64_t count) {
  if (count == 13) return crash(9, "trap: assertion_failed");
  done();
  return count;
}
int32_t crash_ask(int32_t value, int32_t divisor, int32_t (*listen)(int32_t)) {
  int32_t answer = listen(value);
  if (divisor == 0) return crash(2, "trap: division_by_zero");
  done();
  return answer / divisor;
}
