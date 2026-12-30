// ABI cases for scripts/c-client.mts. Only the calls it exercises establish coverage.
#include <pthread.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct { double x; int32_t y; } Point;
typedef struct { uint8_t tag; Point at; uint16_t tail[3]; void *next; } Nested;

static int starts;
static pthread_t starter;
__attribute__((constructor)) static void start(void) { starts++; starter = pthread_self(); }
_Bool started_here(void) { return starts == 1 && pthread_equal(starter, pthread_self()); }

int32_t counter = 7;
int32_t other = 9;
int32_t *slot = &counter;
void *nothing = 0;
Point origin = {1.5, 2};
uint16_t grid[2][2] = {{1, 2}, {3, 4}};
void bump(void) { counter++; slot = &other; }

int8_t echo_i8(int8_t a) { return a; }
uint32_t echo_u32(uint32_t a) { return a; }
int64_t echo_i64(int64_t a) { return a; }
uint64_t echo_u64(uint64_t a) { return a; }
float echo_f32(float a) { return a; }
_Bool invert(_Bool a) { return !a; }
void *echo_pointer(void *a) { return a; }
double mixed(int8_t a, double b, uint16_t c, float d) { return a + b + c + d; }

uint64_t sum(const uint8_t *bytes, size_t length) {
  uint64_t total = 0;
  for (size_t i = 0; i < length; i++) total += bytes[i];
  return total;
}
void fill(uint8_t *bytes, uint32_t length, uint8_t with) { memset(bytes, with, length); }
// Each digit of the answer says which argument arrived where.
int64_t two_buffers(const uint8_t *a, size_t n, const uint8_t *b, size_t m) {
  return a[0] * 1000 + (int64_t)n * 100 + b[0] * 10 + (int64_t)m;
}
int64_t buffer_between(int32_t i, const uint8_t *a, size_t n, int32_t j) {
  return i * 1000 + a[0] * 100 + (int64_t)n * 10 + j;
}
int64_t buffer_last(int32_t i, int32_t j, const uint8_t *a, size_t n) {
  return i * 1000 + j * 100 + a[0] * 10 + (int64_t)n;
}
int64_t five_places(int32_t i, const uint8_t *a, size_t n, const uint8_t *b, size_t m) {
  return i * 10000 + two_buffers(a, n, b, m);
}
const char *broken_text(void) { return "\xff"; }
size_t text_length(const char *text) { return text ? strlen(text) : 99; }
const char *greeting(_Bool known) { return known ? "h\xc3\xa9llo" : 0; }

Point twice(Point p) { p.x *= 2; p.y *= 2; return p; }
Nested step(Nested n, uint16_t by) { n.tag++; n.at = twice(n.at); n.tail[2] += by; return n; }
// One half of each struct is a float, and other arguments come between them.
typedef struct { int32_t id; float weight[3]; } Mark;
Mark weigh(int32_t by, double scale, Mark m, uint8_t more, Point p) {
  m.id += by + more + p.y;
  m.weight[0] = (float)p.x;
  m.weight[2] *= (float)scale;
  return m;
}
// No register is left for the struct, so all of it goes to the stack.
double crowded(int64_t a, int64_t b, int64_t c, int64_t d, int64_t e, int64_t f, Point p) {
  return a + b + c + d + e + f + p.x + p.y;
}
size_t nested_layout[] = {
  sizeof(Nested), offsetof(Nested, tag), offsetof(Nested, at),
  offsetof(Nested, tail), offsetof(Nested, next)
};

typedef int32_t (*Each)(int32_t, const char *);
int32_t each(Each run, int32_t times) {
  int32_t total = 0;
  for (int32_t i = 0; i < times; i++) {
    int32_t one = run(i, "item");
    if (one < 0) return one;
    total += one;
  }
  return total;
}
static int32_t negate(int32_t a) { return -a; }
void *get_negate(void) { return (void *)negate; }

// The kinds say what follows. `w` writes its argument count where the pointer says.
static int64_t take(const char *kinds, va_list extra) {
  int64_t total = 0;
  for (int32_t i = 0; kinds[i]; i++) {
    if (kinds[i] == 'i') total += va_arg(extra, int32_t);
    if (kinds[i] == 'u') total += va_arg(extra, uint32_t);
    if (kinds[i] == 'l') total += va_arg(extra, int64_t);
    if (kinds[i] == 's') total += (int64_t)strlen(va_arg(extra, const char *));
    if (kinds[i] == 'w') *va_arg(extra, uint8_t *) = (uint8_t)(i + 1);
  }
  return total;
}
int64_t gather(const char *kinds, ...) {
  va_list extra;
  va_start(extra, kinds);
  int64_t total = take(kinds, extra);
  va_end(extra);
  return total;
}
// The fixed arguments alone already need the stack.
int64_t gather_late(int32_t a, int32_t b, int32_t c, int32_t d, int32_t e, int32_t f, int32_t g,
                    int32_t h, double x, int32_t i, const char *kinds, ...) {
  va_list extra;
  va_start(extra, kinds);
  int64_t total = a + b + c + d + e + f + g + h + (int64_t)x + i + take(kinds, extra);
  va_end(extra);
  return total;
}

static void (*listener)(uint32_t);
void listen(void (*run)(uint32_t)) { listener = run; }
void unlisten(void) { listener = NULL; }
void notify(uint32_t value) { listener(value); }
void *get_notify(void) { return (void *)notify; }
void *get_listener(void) { return (void *)listener; }
static void *from_thread(void *value) { listener((uint32_t)(uintptr_t)value); return 0; }
// Join off the JS thread. Delivery can need JS before this thread returns,
// or the thread can return before JS receives the notification.
int32_t notify_from_thread(uint32_t value) {
  pthread_t thread;
  int error = pthread_create(&thread, 0, from_thread, (void *)(uintptr_t)value);
  return error ? error : pthread_join(thread, 0);
}
// The same library is loaded on the calling thread and the workers. A synchronous
// implementation must fail the control instead of blocking its own release.
static _Thread_local int on_js_thread;
static pthread_mutex_t fill_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t may_fill = PTHREAD_COND_INITIALIZER;
static int entered, released;

void mark_js_thread(void) { on_js_thread = 1; }

_Bool release_fill(void) {
  pthread_mutex_lock(&fill_lock);
  if (entered && !released) {
    released = 1;
    pthread_cond_broadcast(&may_fill);
  }
  int observed = entered;
  pthread_mutex_unlock(&fill_lock);
  return observed;
}

// The next fill waits again.
void hold_fill(void) {
  pthread_mutex_lock(&fill_lock);
  entered = released = 0;
  pthread_mutex_unlock(&fill_lock);
}

int32_t slow_fill(uint8_t *bytes, size_t length, uint8_t with) {
  if (on_js_thread) return -1;
  pthread_mutex_lock(&fill_lock);
  entered = 1;
  while (!released) pthread_cond_wait(&may_fill, &fill_lock);
  pthread_mutex_unlock(&fill_lock);
  memset(bytes, with, length);
  return (int32_t)length;
}

// Many libraries tidy up this way when a thread ends, which is after a host closed them.
static pthread_key_t tidy_up;
static void tidied(void *left) { (void)left; }
_Bool tidy_up_later(void) {
  return !pthread_key_create(&tidy_up, tidied) && !pthread_setspecific(tidy_up, &tidy_up);
}

// One place, read as an integer or as a double.
union either {
  int64_t whole;
  double part;
};
void halve(union either *value, int32_t is_whole) {
  if (is_whole) value->whole /= 2;
  else value->part /= 2;
}

// The numbers follow the struct in the same memory.
struct counted {
  size_t count;
  int32_t numbers[];
};
void append(struct counted *list, int32_t number) { list->numbers[list->count++] = number; }
