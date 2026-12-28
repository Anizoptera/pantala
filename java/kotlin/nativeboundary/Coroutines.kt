@file:JvmName("Coroutines")

package nativeboundary

import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/**
 * Waits for the answer. Cancelling the coroutine stops the call. A function that then cleans up in
 * Rust is waited for, and its answer still arrives.
 */
public suspend fun <T> Later<T>.await(): T =
  try {
    ended()
  } catch (stopped: CancellationException) {
    cancel(true)
    try {
      withContext(NonCancellable) { ended() }
    } catch (failure: CallFailed) {
      if (failure !is CallFailed.Cancelled) stopped.addSuppressed(failure)
      throw stopped
    }
  }

private suspend fun <T> Later<T>.ended(): T = suspendCancellableCoroutine { waiting ->
  onAnswer { value, failure ->
    if (failure == null) waiting.resume(value) else waiting.resumeWithException(failure)
  }
}

/** The values one by one. Whoever stops collecting closes the stream, so it can be collected once. */
public fun <T> RustStream<T>.flow(): Flow<T> = flow {
  try {
    while (true) {
      val ready = read().await()
      if (ready.isEmpty()) break
      for (value in ready) emit(value)
    }
  } finally {
    close()
  }
}

/** Runs a call that lends functions. Those Rust no longer waits for are stopped with it. */
public suspend fun <T> lending(call: suspend CoroutineScope.() -> T): T {
  var answer: Result<T>? = null
  try {
    coroutineScope {
      try {
        answer = Result.success(call())
      } finally {
        coroutineContext.cancelChildren()
      }
    }
  } catch (stopped: CancellationException) {
    // A cancelled scope throws even after the answer came, which may hold objects to close.
    if (answer == null) throw stopped
  }
  return answer!!.getOrThrow()
}

/** A function Rust waits for. It runs where the caller of the Rust function runs. */
public fun asked(scope: CoroutineScope, function: suspend (Array<Any?>) -> Any?): Passed =
  object : Passed() {
    override fun run(arguments: Array<Any?>): Any? =
      throw IllegalStateException("Only an async function can wait for this one.")

    override fun start(arguments: Array<Any?>, answer: Answer) {
      scope
        .launch {
          val value =
            try {
              orNull(function(arguments))
            } catch (stopped: CancellationException) {
              throw stopped
            } catch (failure: Throwable) {
              // Rust decides what a failure means to the call around it.
              answer.failure(failure)
              return@launch
            }
          answer.value(value)
        }
        // A cancelled scope never even starts it.
        .invokeOnCompletion { stopped -> if (stopped != null) answer.failure(stopped) }
    }
  }

/**
 * A function of an object that Rust keeps. No caller waits around it, so it runs on the executor of
 * the library, and is cancelled once Rust no longer waits for it.
 */
public fun keptAsked(function: suspend (Array<Any?>) -> Any?): Passed =
  object : Passed() {
    override fun run(arguments: Array<Any?>): Any? =
      throw IllegalStateException("Only an async function can wait for this one.")

    override fun start(arguments: Array<Any?>, answer: Answer) {
      val scope = CoroutineScope(answer.executor().asCoroutineDispatcher())
      asked(scope, function).start(arguments, answer)
      answer.onWithdrawn { scope.cancel() }
    }
  }
