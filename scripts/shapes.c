// Every way a C library can take, return, keep or call something. scripts/c-client.mts binds it.
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef struct { double x; int32_t y; } Point;
typedef struct { uint8_t tag; Point at; uint16_t tail[3]; void *next; } Nested;

int32_t counter = 7;
int32_t other = 9;
int32_t *slot = &counter;
void *nothing = 0;
Point origin = {1.5, 2};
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
size_t nested_size(void) { return sizeof(Nested); }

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

static void (*listener)(uint32_t);
void listen(void (*run)(uint32_t)) { listener = run; }
void notify(uint32_t value) { listener(value); }
static void *from_thread(void *value) { listener((uint32_t)(uintptr_t)value); return 0; }
void notify_from_thread(uint32_t value) {
  pthread_t thread;
  pthread_create(&thread, 0, from_thread, (void *)(uintptr_t)value);
  pthread_detach(thread);
}
int32_t slow_fill(uint8_t *bytes, size_t length, uint8_t with) {
  usleep(30000);
  memset(bytes, with, length);
  return (int32_t)length;
}
