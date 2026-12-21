// SPDX-License-Identifier: LicenseRef-MITNC-1.0
#[path = "support/command_observer.rs"]
mod observer;
fn main() {
    println!("{}", observer::observe());
}
