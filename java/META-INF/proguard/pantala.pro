# JNI finds native methods by the name of their class.
-keep class pantala.s*.Entry { *; }
# Rust runs this method by its name.
-keepclassmembers class pantala.Functions { static void invoke(int, int); }
# Found by name, so that a program without JNA or java.lang.foreign can load the rest.
-keep class pantala.JnaCarrier* { *; }
-keep class com.sun.jna.** { *; }
-dontwarn com.sun.jna.**
-dontwarn java.awt.**
-dontwarn java.lang.foreign.**
-dontwarn kotlin.**
-dontwarn kotlinx.coroutines.**
