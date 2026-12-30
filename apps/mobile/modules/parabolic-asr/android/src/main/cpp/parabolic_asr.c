// The bridge between Kotlin and TinyASR's C API. Nothing here writes audio or text anywhere but back to the caller.
#include <jni.h>

#include "tinyasr.h"

JNIEXPORT jint JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_version(JNIEnv *env, jobject self) {
  (void)env;
  (void)self;
  return (jint)tinyasr_version();
}
