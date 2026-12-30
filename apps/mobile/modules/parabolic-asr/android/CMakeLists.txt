cmake_minimum_required(VERSION 3.22.1)
project(parabolic_asr C)

if(NOT EXISTS "${TINYASR_LIB}")
  message(FATAL_ERROR "TINYASR_LIB does not point to libtinyasr.a")
endif()

add_library(tinyasr STATIC IMPORTED)
set_target_properties(tinyasr PROPERTIES IMPORTED_LOCATION "${TINYASR_LIB}")

add_library(parabolic_asr SHARED src/main/cpp/parabolic_asr.c)
target_compile_options(parabolic_asr PRIVATE -ffunction-sections -fdata-sections -fvisibility=hidden)
# m and dl: what the Rust standard library inside libtinyasr.a calls.
target_link_libraries(parabolic_asr PRIVATE tinyasr m dl)
# --wrap=dlsym: keeps panic messages out of crash reports (see __wrap_dlsym in parabolic_asr.c).
target_link_options(parabolic_asr PRIVATE
  -Wl,--wrap=dlsym
  -Wl,--gc-sections
  -Wl,--exclude-libs,ALL
  -Wl,-z,max-page-size=16384)
