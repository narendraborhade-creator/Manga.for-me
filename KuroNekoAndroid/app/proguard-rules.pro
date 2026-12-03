# Keep annotations & JavaScript bridge entry points intact when obfuscation/shrinking is enabled
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.example.kuroneko.AndroidBridge { *; }
-keep class com.example.kuroneko.data.** { *; }

# Kotlin Coroutines & OkHttp safety rules
-dontwarn kotlinx.coroutines.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
