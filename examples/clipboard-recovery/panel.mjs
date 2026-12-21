// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// One panel per mount. The host owns its container across chapter changes.
export function createPasteRecovery(container, chapterLabel) {
  const doc = container.ownerDocument;
  const panel = doc.createElement('section');
  panel.setAttribute('aria-label', chapterLabel);
  panel.lang = 'en';
  const heading = doc.createElement('h2');
  heading.textContent = chapterLabel;
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  const actions = doc.createElement('div');
  actions.hidden = true;
  panel.append(heading, status, actions);
  container.append(panel);

  let owner, timer, transferred = null;
  let closed = false;

  function button(label, action) {
    const control = doc.createElement('button');
    control.type = 'button';
    control.textContent = label;
    control.addEventListener('click', action);
    return control;
  }

  function offer() {
    status.textContent = closed
      ? 'Chapter closed. Keep or discard the original paste.'
      : 'Paste stopped. Check the document, then keep or discard the original before pasting again.';
    actions.hidden = false;
  }

  // A timeout retires the decoder. Its result will not be inserted, but
  // the original is still owned by that decoder until it actually settles.
  function checkReady() {
    if (closed) return;
    timer = undefined;
    if (owner.resources().clipboard.retainedRecoveries === 1) offer();
    else timer = setTimeout(checkReady, 500);
  }

  function finish(message) {
    transferred = null;
    actions.hidden = true;
    status.textContent = message;
    status.focus({ preventScroll: true });
  }

  function keep() {
    const recovery = closed ? transferred : owner.clipboard.takeRecovery();
    if (!recovery) return;
    const copy = doc.createElement('div');
    for (const [format, item] of Object.entries(recovery.capture.representations)) {
      if (item.status !== 'complete_local') continue;
      const label = doc.createElement('p');
      label.textContent = format;
      const source = doc.createElement('pre');
      source.tabIndex = 0;
      source.textContent = item.text; // Includes raw HTML as inert text.
      copy.append(label, source);
    }
    if (!copy.childElementCount) {
      finish('No complete text was captured. Copy the source again.');
      return;
    }
    copy.append(button('Clear saved copy', () => {
      copy.remove();
      if (actions.hidden && timer === undefined && !panel.querySelector('pre')) {
        status.textContent = 'Saved copy cleared.';
      }
      status.focus({ preventScroll: true });
    }));
    panel.append(copy);
    finish('Available formats are shown below until cleared or the page closes.');
  }

  function discard() {
    if (closed ? transferred !== null : owner.clipboard.releaseRecovery()) finish('Original discarded.');
  }
  actions.append(button('Keep original', keep), button('Discard', discard));

  return {
    bind(mounted) { owner = mounted; },
    onPasteResult(outcome) {
      // A blocked retry reports "none". It cannot replace the first decision.
      if (closed || outcome.recovery === 'none') return;
      clearTimeout(timer);
      if (outcome.recovery === 'retained') offer();
      else {
        status.textContent = 'Paste timed out. Waiting for the original to become available.';
        checkReady();
      }
    },
    async retire(transfer) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      owner = null;
      actions.hidden = true;
      if (!transfer) {
        if (!panel.querySelector('pre')) panel.remove();
        return;
      }
      if (transfer.status === 'pending') {
        status.textContent = 'Chapter closed. Waiting for the original paste.';
        transferred = await transfer.completion;
      } else transferred = transfer.recovery;
      if (transferred) offer();
      else status.textContent = 'Chapter closed. No paste to recover.';
    },
  };
}
