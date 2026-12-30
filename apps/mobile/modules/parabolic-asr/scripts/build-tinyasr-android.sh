#!/usr/bin/env bash
# Builds libtinyasr.a for Android arm64-v8a from the pinned upstream commit (ADR 0012). Needs git, Rust with the
# aarch64-linux-android target, and ANDROID_NDK_HOME. Run on the build machine; the library is never committed.
set -euo pipefail

REPO=https://github.com/dkaraush/tinyasr
PIN=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
NDK_VERSION=27.1.12297006
TARGET=aarch64-linux-android
API=26

: "${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME to NDK $NDK_VERSION}"
if ! grep -q "Pkg.Revision *= *$NDK_VERSION" "$ANDROID_NDK_HOME/source.properties"; then
  echo "ANDROID_NDK_HOME is not NDK $NDK_VERSION" >&2
  exit 1
fi

case "$(uname -s)" in
  Linux) host=linux-x86_64 ;;
  Darwin) host=darwin-x86_64 ;;
  *) echo "unsupported build machine: $(uname -s)" >&2; exit 1 ;;
esac
tools="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$host/bin"

module_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$module_dir/android/src/main/jniLibs/arm64-v8a"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git clone --quiet "$REPO" "$work/tinyasr"
cd "$work/tinyasr"
git checkout --quiet --detach "$PIN"
head="$(git rev-parse HEAD)"
if [ "$head" != "$PIN" ]; then
  echo "checked out $head, expected $PIN" >&2
  exit 1
fi

export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$tools/${TARGET}${API}-clang"
export CC_aarch64_linux_android="$tools/${TARGET}${API}-clang"
export AR_aarch64_linux_android="$tools/llvm-ar"
# A CARGO_TARGET_DIR from the environment would move the output.
CARGO_TARGET_DIR="$work/tinyasr/target" cargo build --release --target "$TARGET" --features c-api

mkdir -p "$out"
"$tools/llvm-strip" --strip-debug "target/$TARGET/release/libtinyasr.a"
cp "target/$TARGET/release/libtinyasr.a" "$out/libtinyasr.a"

echo "wrote $out/libtinyasr.a"
echo "size: $(wc -c < "$out/libtinyasr.a" | tr -d ' ') bytes"
if command -v sha256sum >/dev/null; then sha256sum "$out/libtinyasr.a"; else shasum -a 256 "$out/libtinyasr.a"; fi
