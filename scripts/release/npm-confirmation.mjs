// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Preload only in the pinned npm CLI. Its normal output and logs can contain
// private challenge URLs. Pass only fixed events to the publisher on fd 3.
import { writeSync } from 'node:fs';

const send = event => writeSync(3, event + '\n');
let web = false;
let otp = false;
process.on('log', (level, title, detail) => {
  if (level === 'verbose' && title === 'web auth') {
    if (detail === 'opening url pair') {
      web = true;
      send('web-start');
    } else if (detail === 'done-check finished') {
      send('web-done');
    }
  }
  if (level === 'error' && title === 'code' && ['EOTP', 'E400', 'E401', 'E403'].includes(detail)) send(detail);
});

// With publish and dist-tag the other interactive read is a classic OTP.
process.on('input', event => {
  if (web) return;
  if (event === 'read') {
    otp = true;
    send('otp-start');
  } else if (event === 'end' && otp) {
    otp = false;
    send('otp-end');
  }
});
