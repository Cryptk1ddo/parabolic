// The bridge between Kotlin and TinyASR's C API. Nothing here writes audio or text anywhere but back to the caller.
// TinyASR's error messages are never passed on: Kotlin reports a code and its own words.
#define _GNU_SOURCE
#include <jni.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "tinyasr.h"

#define BLOCK 512

// Through a volatile pointer, so the compiler cannot drop the write before free() or return.
static void wipe(void *data, size_t len) {
  volatile unsigned char *p = data;
  while (len--) *p++ = 0;
}

// Rust looks up android_set_abort_message with dlsym and gives it the message of a panic, which can quote the text being
// worked on; Android then puts it in logcat and the crash report. Not finding the function, Rust aborts without one.
// The linker's --wrap=dlsym sends every dlsym call in this library here, and nothing outside it.
void *__real_dlsym(void *handle, const char *name);
void *__wrap_dlsym(void *handle, const char *name) {
  if (name != NULL && strcmp(name, "android_set_abort_message") == 0) return NULL;
  return __real_dlsym(handle, name);
}

// As in tinyasr.h: returns the number of big cores (0: unknown, nothing pinned).
static int pin_to_big_cores(void) {
  int cap[CPU_SETSIZE], n = 0, max = 0, big = 0;
  for (; n < CPU_SETSIZE; n++) {
    char path[64];
    snprintf(path, sizeof path, "/sys/devices/system/cpu/cpu%d/cpu_capacity", n);
    FILE *f = fopen(path, "r");
    if (f == NULL) break;
    if (fscanf(f, "%d", &cap[n]) != 1) cap[n] = 0;
    fclose(f);
    if (cap[n] > max) max = cap[n];
  }
  cpu_set_t set;
  CPU_ZERO(&set);
  for (int i = 0; i < n; i++)
    if (max > 0 && cap[i] * 10 >= max * 9) {
      CPU_SET(i, &set);
      big++;
    }
  if (big > 0) sched_setaffinity(0, sizeof set, &set);
  return big;
}

// Copies the JSON at once: it is only valid until the session's next call.
static jbyteArray json_bytes(JNIEnv *env, const char *json) {
  if (json == NULL) return NULL;
  jsize len = (jsize)strlen(json);
  jbyteArray bytes = (*env)->NewByteArray(env, len);
  if (bytes != NULL) (*env)->SetByteArrayRegion(env, bytes, 0, len, (const jbyte *)json);
  return bytes;
}

JNIEXPORT jint JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_version(JNIEnv *env, jobject self) {
  (void)env;
  (void)self;
  return (jint)tinyasr_version();
}

JNIEXPORT jlong JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_load(JNIEnv *env, jobject self, jstring asr_path,
                                                                     jstring vad_path) {
  (void)self;
  const char *asr = (*env)->GetStringUTFChars(env, asr_path, NULL);
  if (asr == NULL) return 0;
  const char *vad = (*env)->GetStringUTFChars(env, vad_path, NULL);
  if (vad == NULL) {
    (*env)->ReleaseStringUTFChars(env, asr_path, asr);
    return 0;
  }
  char err[256];
  tinyasr_models *models = tinyasr_load_file(asr, vad, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, vad_path, vad);
  (*env)->ReleaseStringUTFChars(env, asr_path, asr);
  if (models != NULL) {
    int big = pin_to_big_cores();
    tinyasr_set_threads(models, big > 0 ? (uint32_t)big : 1);
  }
  return (jlong)(intptr_t)models;
}

JNIEXPORT void JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_free(JNIEnv *env, jobject self, jlong models) {
  (void)env;
  (void)self;
  tinyasr_free((tinyasr_models *)(intptr_t)models);
}

JNIEXPORT jlong JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_sessionNew(JNIEnv *env, jobject self, jlong models,
                                                                           jstring lang) {
  (void)self;
  const char *code = (*env)->GetStringUTFChars(env, lang, NULL);
  if (code == NULL) return 0;
  char err[256];
  // No clock; beam 0 is the default width; low_cpu off.
  tinyasr_session *session =
      tinyasr_session_new((const tinyasr_models *)(intptr_t)models, code, NULL, 0, 0, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, lang, code);
  return (jlong)(intptr_t)session;
}

JNIEXPORT jbyteArray JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_push(JNIEnv *env, jobject self, jlong session,
                                                                          jshortArray pcm, jint n) {
  (void)self;
  if (n <= 0 || n > (*env)->GetArrayLength(env, pcm)) return NULL;
  float *samples = malloc((size_t)n * sizeof *samples);
  if (samples == NULL) return NULL;
  // Region copies into our own block: GetShortArrayElements could leave a copy of the audio that nothing zeroes.
  jshort block[BLOCK];
  for (jint done = 0; done < n;) {
    jint take = n - done < BLOCK ? n - done : BLOCK;
    (*env)->GetShortArrayRegion(env, pcm, done, take, block);
    for (jint i = 0; i < take; i++) samples[done + i] = (float)block[i] / 32768.0f;
    done += take;
  }
  const char *json = tinyasr_session_push((tinyasr_session *)(intptr_t)session, samples, (size_t)n);
  wipe(block, sizeof block);
  wipe(samples, (size_t)n * sizeof *samples);
  free(samples);
  return json_bytes(env, json);
}

JNIEXPORT jbyteArray JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_finish(JNIEnv *env, jobject self,
                                                                            jlong session) {
  (void)self;
  return json_bytes(env, tinyasr_session_finish((tinyasr_session *)(intptr_t)session));
}

JNIEXPORT void JNICALL Java_studio_dfrnt_parabolic_asr_TinyAsr_sessionFree(JNIEnv *env, jobject self, jlong session) {
  (void)env;
  (void)self;
  tinyasr_session_free((tinyasr_session *)(intptr_t)session);
}
