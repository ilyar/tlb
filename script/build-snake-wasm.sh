#!/usr/bin/env bash
set -euo pipefail

source_dir=$(realpath "${1:?TON source required}")
build=$(realpath -m "${2:?Build directory required}")
out=$(realpath -m "${3:?Output directory required}")
mkdir -p "$build/td/utils" "$out"
cd "$source_dir"

# The generator uses CRC32 from zlib and no VM or cryptography backends
sed -E 's/#cmakedefine01 (.*)/#define \1 0/;s/TD_HAVE_ZLIB 0/TD_HAVE_ZLIB 1/' \
    tdutils/td/utils/config.h.in >"$build/td/utils/config.h"
emcc -Oz -c third-party/zlib/crc32.c -o "$build/crc32.o"
em++ -std=c++20 -Oz -fexceptions -Icrypto -Itdutils -Ithird-party/zlib -I"$build" -I. \
    crypto/tl/tlbc.cpp crypto/parser/{srcread,lexer,symtable}.cpp \
    crypto/common/{bigint,refcnt,refint}.cpp \
    tdutils/td/utils/{crypto,StringBuilder,Slice,check,logging,filesystem,Status,StackAllocator}.cpp \
    tdutils/td/utils/port/{detail/NativeFd,PollFlags,thread_local,Clocks,FileFd,Stat,path}.cpp \
    "$build/crc32.o" -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain \
    -sENVIRONMENT=web,worker,node -o "$out/tlbc.js"
cp LICENSE.LGPL GPLv2 LGPLv2 "$out/"
