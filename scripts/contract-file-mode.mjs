// SPDX-License-Identifier: LicenseRef-MITNC-1.0

// Contract pins use the permission part of Git's regular-file modes.
// Checkout umask changes read/write bits. Reject even a single execute
// bit on a pinned non-executable file, including group or other execute.
export function contractFileMode(mode) {
  return (mode & 0o111) === 0 ? 0o644 : 0o755;
}
