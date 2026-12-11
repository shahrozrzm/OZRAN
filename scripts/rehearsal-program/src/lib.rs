//! Throwaway program for the Squads Devnet rehearsal. It only logs its version.
#![no_std]

use solana_define_syscall::definitions::sol_log_;

#[cfg(not(feature = "v2"))]
const VERSION: &[u8] = b"rehearsal v1";
#[cfg(feature = "v2")]
const VERSION: &[u8] = b"rehearsal v2";

/// # Safety
/// Called by the runtime with its input buffer, which this program does not read.
#[no_mangle]
pub unsafe extern "C" fn entrypoint(_input: *mut u8) -> u64 {
    sol_log_(VERSION.as_ptr(), VERSION.len() as u64);
    0
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop {}
}
