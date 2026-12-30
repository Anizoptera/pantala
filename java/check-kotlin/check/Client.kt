package check

import demo.*
import java.math.BigInteger
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger
import kotlin.system.exitProcess
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import nativeboundary.CallFailed
import nativeboundary.Effect
import nativeboundary.Library
import nativeboundary.Outcome
import nativeboundary.Route
import nativeboundary.Tuples
import nativeboundary.flow

// What Kotlin adds to the runtime that the Java client checks: its own classes, null where Rust has
// `Option`, `suspend`, flows, and functions of the caller that suspend.

private fun <T> same(expected: T, found: T) =
  if (expected == found) Unit else throw AssertionError("expected $expected but found $found")

private inline fun fails(effect: Effect, job: () -> Unit): CallFailed {
  try {
    job()
  } catch (failure: CallFailed) {
    if (failure.effect != effect) throw AssertionError("not $effect", failure)
    return failure
  }
  throw AssertionError("this did not fail")
}

/**
 * Something another thread does. A program that never does it is frozen. This counts its own looks and
 * not the time, because a machine that stood still says nothing about the library.
 */
private suspend fun until(what: String, holds: () -> Boolean) {
  repeat(10_000) { if (holds()) return else delay(1) }
  throw AssertionError("frozen before $what")
}

private class Client(val library: Library) {
  val shapes = Shapes(library)
  val search = TextSearch(library)

  fun forms() {
    val every = EveryForm(library)
    val all = every.allForms()
    same(true, every.isAllForms(all))
    same(all, every.allForms())
    same(all.hashCode(), every.allForms().hashCode())
    same(false, every.isAllForms(all.copy(letter = "x")))
    same(Corner(2.0, 3.0), all.ticked.single().corner)
    val given = object : Any_ {
      override fun `return`(`in`: List_) = `in`
      override fun wait_() = 0
    }
    for (value in all.strange) same(Outcome.ok(value), StrangeNames(library).delete(given, value))
    same(true, WideForms(library).run { isWidest(widest()) })
    every.toy("name").use {
      same("name", it.toString_())
      same(5, it.getClass_({ one -> one + 1 }, { 3 }))
    }
    for (occasion in listOf(Occasion.Hello, Occasion.Greeting("a"), Occasion.Optional(), Occasion.Birthday("b", 3)))
      same(occasion, shapes.sameOccasion(occasion))
    val kind = when (val place = shapes.samePlaces(listOf(Place.Point(1, 2))).single()) {
      Place.Nowhere -> 0
      is Place.Point -> place.second
    }
    same(2, kind)
    same(OddNames(true, "a", 2), shapes.sameOddNames(OddNamesInput(true, "a")))
    same(2, shapes.addOrOne(1))
    same(null, shapes.gradient(Line(Tuples.Two(0f, 0f), Tuples.Two(0f, 1f))))
    same(mapOf<String, Any?>("a" to listOf(1L, null)), shapes.sameJson(mapOf("a" to listOf(1, null))))
    same(shapes.samples(300), shapes.sameSamples(shapes.samples(300)))
    val rows = search.listRows(300)
    same(rows, search.listRows(300))
    same("\ufeffnäme \"299\" 😀", rows.last().name)
    same(Outcome.error(SearchError.TooMany(1000)), search.findLines(QueryInput("a", 1000), ""))
    val files = DocumentTools(library)
    val file = File("a", byteArrayOf(1), listOf(byteArrayOf(2)))
    same(file, files.changeFiles(listOf(file), byteArrayOf(0)).single())
    same(file.hashCode(), file.copy(data = byteArrayOf(1)).hashCode())
  }

  fun functions() {
    val document = search.openDocument("a\nbb\nc").orThrow()
    same(listOf("a", "c"), document.keepLines { _, index -> index != 1L })
    same("Some(3)", shapes.catch { none, name -> if (none == null) name.length - 2L else null })
    same("None", shapes.catch { _, _ -> null })
    val mine = IllegalStateException("mine")
    val told = fails(Effect.UNCERTAIN) { shapes.catch { _, _ -> throw mine } }
    if (told.cause !== mine) throw AssertionError("the exception of the caller is gone", told)
    document.close()
  }

  suspend fun later() {
    same("a", shapes.sameLater("a"))
    same(null, shapes.sameLater(null))
    fails(Effect.UNCERTAIN) { search.stopAfterStart() }
    same(42, TokioTools(library).double(21))
    // Many at once, more than may run at once.
    same((1..100).sum(), coroutineScope { (1..100).map { async { (shapes.sameLater(it) as Long).toInt() } }.awaitAll().sum() })
  }

  suspend fun lending() = coroutineScope {
    // They run where the caller runs, so they can touch what belongs to it.
    val here = Thread.currentThread()
    val asked = AtomicInteger()
    val sum = search.sumAnswers(longArrayOf(1, 2, 3)) { number ->
      asked.incrementAndGet()
      yield()
      if (Thread.currentThread() !== here) throw AssertionError("a function ran on another thread")
      number * 2
    }
    same(Outcome.ok(12L), sum)
    same(3, asked.get())
    val refused = search.sumAnswers(longArrayOf(1)) { throw IllegalStateException("mine") }
    same(true, refused.error?.contains("mine"))
    same(Outcome.ok("Hello Al"), shapes.introduceLater({ "Al" }, { name -> "Hello $name" }))
    same(Outcome.ok(56L), shapes.askFromThreads(8) { it * 2 })
    val titles = mutableMapOf("1" to "old")
    val done = shapes.withCatalogue({ titles[it] }, { id, title -> titles[id] = title }) { catalogue ->
      same(Outcome.ok("old"), catalogue.rename("1", "new"))
    }
    same(Outcome.ok(null), done)
    same("new", titles["1"])
  }

  suspend fun kept() {
    val here = Thread.currentThread()
    var takesFirst = false
    val began = CompletableDeferred<Unit>()
    val stopped = CompletableDeferred<Unit>()
    val titles = ConcurrentHashMap<BigInteger, Title>()
    val shelf = object : Shelf {
      override suspend fun load(id: BigInteger): Outcome<Title?, ShelfError> {
        if (id == BigInteger.TEN) throw IllegalStateException("no luck")
        if (titles.isEmpty()) return Outcome.ok(null)
        // Rust asks for two and takes the first. One that had not begun would never run.
        if (id == BigInteger.ONE)
          try {
            began.complete(Unit)
            awaitCancellation()
          } finally {
            stopped.complete(Unit)
          }
        if (takesFirst) began.await()
        return Outcome.ok(titles[id])
      }

      override suspend fun store(id: BigInteger, title: Title): Outcome<Void?, ShelfError> {
        delay(1)
        if (titles.size == 1) return Outcome.error(ShelfError.Full(1))
        titles[id] = title
        return Outcome.ok(null)
      }

      override suspend fun opened(by: Bird) = by.use { same("robin", it.name()) }

      override fun label() = if (Thread.currentThread() === here) "novels" else "elsewhere"
    }
    same(false, shapes.hasShelf(null))
    val library = shapes.openLibrary(shelf).orThrow()
    same(Outcome.ok("novels"), library.label())
    val two = BigInteger.valueOf(2)
    same(Outcome.ok(null), library.rename(two, "Emma"))
    same(Outcome.error(ShelfError.Full(1)), library.rename(two, "Persuasion"))
    same(true, (library.rename(BigInteger.TEN, "x").error as ShelfError.Broken).value.contains("no luck"))
    same(Outcome.ok(null), library.welcome("robin"))
    takesFirst = true
    same("Emma", library.firstOfTwo().orThrow()?.text)
    until("the other question was withdrawn") { stopped.isCompleted }
    library.close()

    val heard = ConcurrentLinkedQueue<Long>()
    val listener = object : Listener {
      override suspend fun heard(number: Long) = heard.add(number) && number < 3
    }
    val radio = shapes.tune(listener, 1)
    until("it heard enough") { !radio.isOn() }
    same(listOf(0L, 1L, 2L, 3L), heard.toList())
    radio.close()
  }

  suspend fun cancelling() = coroutineScope {
    val tokio = TokioTools(library)
    val forever = launch { tokio.waitForever() }
    yield()
    forever.cancelAndJoin()
    same(true, forever.isCancelled)
    same(null, withTimeoutOrNull(20) { tokio.waitForever() })

    // Rust cleans up before the coroutine ends, and hands over what it has.
    val before = search.openDocuments()
    val started = CompletableDeferred<Unit>()
    var last: Outcome<Document, String>? = null
    val stopping = launch(start = CoroutineStart.UNDISPATCHED) {
      last = search.readUntilStopped("a\nb") { started.complete(Unit) }
    }
    started.await()
    delay(20)
    stopping.cancelAndJoin()
    same(2, last!!.orThrow().use { search.lineCount(it) })
    same(before, search.openDocuments())

    // A function that still runs for a cancelled call is cancelled too.
    var left = false
    val waiting = CompletableDeferred<Unit>()
    val asking = launch {
      search.sumAnswers(longArrayOf(1)) {
        try {
          waiting.complete(Unit)
          awaitCancellation()
        } finally {
          left = true
        }
      }
    }
    waiting.await()
    asking.cancelAndJoin()
    same(true, left)

    // Two places, both taken. Whoever waits behind them can leave without having run.
    val few = FewPlaces(library)
    few.letGo(false)
    val blocked = List(2) { launch { few.block() } }
    until("two calls run") { few.inside() == 2L }
    val behind = launch { few.block() }
    yield()
    behind.cancelAndJoin()
    same(2, few.inside())
    few.letGo(true)
    blocked.joinAll()
  }

  suspend fun streams() {
    same((0L..499).toList(), search.countUp(500).orThrow().flow().toList())
    same(listOf(0L, 1L), search.countUp(999).orThrow().flow().take(2).toList())
    until("the left stream closed") { search.counted()[1] == 0L }
    fails(Effect.UNCERTAIN) { search.countUp(2000).orThrow().flow().toList() }
    same(search.listRows(300), search.streamRows(300).flow().toList())
    val silent = search.observeRead()
    same(null, withTimeoutOrNull(20) { search.staySilent(silent).flow().first() })
    silent.released()
    until("the silent stream closed") { search.counted()[1] == 0L }
  }

  suspend fun closing() {
    val own = Library.at(file).through(route)
    val texts = TextSearch(own)
    same("a", texts.reverse("a"))
    own.close()
    fails(Effect.NONE) { texts.reverse("a") }
    fails(Effect.NONE) { texts.listRowsLater(1) }
  }
}

private lateinit var file: String
private lateinit var route: Route

fun main(arguments: Array<String>) {
  file = arguments[0]
  route = Route.valueOf(arguments[1])
  val library = Library.at(file).through(route)
  val client = Client(library)
  val jobs: List<Pair<String, suspend () -> Unit>> =
    listOf(
      "forms" to { client.forms() },
      "functions" to { client.functions() },
      "later" to { client.later() },
      "lending" to { client.lending() },
      "kept" to { client.kept() },
      "cancelling" to { client.cancelling() },
      "streams" to { client.streams() },
      "closing" to { client.closing() },
    )
  var broken = 0
  for ((name, job) in jobs)
    try {
      runBlocking {
        val work = launch { job() }
        until("$name ended") { work.isCompleted }
      }
    } catch (failure: Throwable) {
      broken++
      println("BROKEN $name")
      failure.printStackTrace(System.out)
    }
  library.close()
  println((if (broken == 0) "PASSED" else "FAILED") + " Kotlin $route")
  if (broken != 0 || System.getProperty("java.vm.name") == "Dalvik") exitProcess(broken)
}
