// SPDX-License-Identifier: LicenseRef-MITNC-1.0
#[path = "support/history_observer.rs"]
mod observer;
fn main() {
    println!("{}", observer::observe());
}
