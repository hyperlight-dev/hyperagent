/*
Copyright 2026  The Hyperlight Authors.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

//! Libc overrides required by the analysis guest.
//!
//! picolibc (via hyperlight-guest-bin) provides putchar/fflush/localtime_r, so we
//! override the time functions — via `-wrap=clock_gettime`/`-wrap=gettimeofday`
//! link flags (see build.rs) — to return a deterministic fixed timestamp.

mod clock;
#[cfg(target_arch = "aarch64")]
mod string;

// QuickJS permits zero when the allocator cannot report usable allocation sizes.
#[unsafe(no_mangle)]
extern "C" fn malloc_usable_size(_ptr: *mut core::ffi::c_void) -> usize {
    0
}
