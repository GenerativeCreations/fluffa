/** Native modal scope supplies focus containment and inert background controls. */
export function openModalDialog(dialog: HTMLDialogElement, initialFocus: HTMLElement): () => void {
  const previous = dialog.ownerDocument.activeElement as HTMLElement | null;
  dialog.showModal();
  initialFocus.focus({ preventScroll: true });
  return () => {
    const focusedModal = dialog.ownerDocument.activeElement?.closest("dialog[open]");
    const newerModalOwnsFocus = focusedModal != null && focusedModal !== dialog;
    if (dialog.open) dialog.close();
    // React may remove the dialog before passive cleanup. Restore only a surviving
    // opener, and never steal focus from a newer native modal.
    const active = dialog.ownerDocument.activeElement;
    if (!newerModalOwnsFocus && previous?.isConnected && !active?.closest("dialog[open]")) previous.focus({ preventScroll: true });
  };
}
