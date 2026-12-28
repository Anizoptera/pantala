@file:JvmName("Kotlin")

package nativeboundary

/** A function Rust runs on the thread that called it. */
public fun passed(function: (Array<Any?>) -> Any?): Passed =
  object : Passed() {
    override fun run(arguments: Array<Any?>): Any? = orNull(function(arguments))
  }

/** The runtime has null for nothing. */
internal fun orNull(value: Any?): Any? = if (value === Unit) null else value
